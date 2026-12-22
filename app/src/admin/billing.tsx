// 運営管理画面：料金設定、契約・請求、グループ、料金の予告（管理者だけ）
import { Hono } from 'hono';
import { all, friendly, insert } from './data';
import { Page, form, type AdminEnv, type Ctx } from './ui';
import {
  NOTICE_DAYS, PAYER_SQL, PRICE_NOTICE_DAYS, daysBetween, loadSettings, loadTiers, pendingNotices, retryFailed, runBilling, scheduleCancel, sendNotices, sendPriceNotices, undoCancel,
} from '../lib/billing';
import { addDays } from '../lib/hours';
import { iso } from './auth';
import { jstClock } from '../lib/hours';
import { getNotifier, getProvider } from '../lib/pay';

export const billing = new Hono<AdminEnv>();

// 契約と請求のデータは管理者だけが扱う
for (const path of ['/pricing', '/contracts', '/groups', '/billing-notices']) {
  billing.use(path, async (c, next) => (c.get('staff').role === 'admin' ? next() : c.text('管理者だけが使えます', 403)));
  billing.use(`${path}/*`, async (c, next) => (c.get('staff').role === 'admin' ? next() : c.text('管理者だけが使えます', 403)));
}

const go = (c: Ctx, path: string, key: 'ok' | 'error', m: string) => c.redirect(`/admin/${path}?${key}=${encodeURIComponent(m)}`, 303);
const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const dateOk = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
/** 開発時だけ、処理する日を指定できる */
const todayOf = (c: Ctx, given = '') => (c.env.ALLOW_DEBUG_CLOCK === '1' && dateOk(given) ? given : jstClock(new Date()).date);

// ---- 料金設定 ----

billing.get('/pricing', async (c) => {
  const [s, tiers] = await Promise.all([loadSettings(c.env.DB), loadTiers(c.env.DB)]);
  const rows = [...tiers].reverse();
  const logs = await all<{ created_at: string; summary: string; name: string | null }>(c.env.DB,
    'SELECT l.created_at, l.summary, a.display_name AS name FROM settings_logs l LEFT JOIN owner_accounts a ON a.id = l.actor_id ORDER BY l.created_at DESC LIMIT 30');
  while (rows.length < 5) rows.push({ min_stores: 0, discount_percent: 0 });
  return c.html(
    <Page title="料金設定" staff={c.get('staff')} current="pricing" ok={c.req.query('ok')} error={c.req.query('error')}>
      <form method="post" class="box">
        <h2>公開日と月額</h2>
        <div class="row">
          <label>サービスの公開日<input type="date" name="launch_date" value={s?.launch_date ?? ''} required /></label>
          <label>有料の開始日（公開日の1年後）<input type="date" name="paid_start_date" value={s?.paid_start_date ?? ''} required /></label>
          <label>現在の月額（税込・円）<input type="number" name="monthly_price" min="0" value={s?.monthly_price ?? 500} required /></label>
        </div>
        <p class="warn">値下げは、ここを変えるとすぐ適用します。値上げは、下の「新しい月額」と適用開始日で予約します。適用開始日は{PRICE_NOTICE_DAYS}日以上先にして、契約中のオーナーにSMSで知らせます。有料の開始日も、1か月以上前に知らせてください。公開日を登録した日から、無料の1年が始まります。</p>
        <div class="row">
          <label>新しい月額（予約・任意）<input type="number" name="next_price" min="0" value={s?.next_price ?? ''} /></label>
          <label>適用開始日（その日以降の請求から）<input type="date" name="next_price_from" value={s?.next_price_from ?? ''} /></label>
        </div>
        <h2>グループ割引</h2>
        <p>契約する店舗数が「店舗数」以上のとき、割引率を適用します。使わない行は店舗数を0にします。変更は新しい請求から適用します。</p>
        <table>
          <tr><th>店舗数（2以上）</th><th>割引率（％）</th></tr>
          {rows.map((t, i) => (
            <tr>
              <td><input type="number" name={`min.${i}`} min="0" value={t.min_stores || ''} /></td>
              <td><input type="number" name={`pct.${i}`} min="0" max="100" value={t.min_stores ? t.discount_percent : ''} /></td>
            </tr>
          ))}
        </table>
        <p><button class="primary">保存する</button></p>
      </form>
      <div class="box scroll">
        <h2>変更の履歴</h2>
        <table>{logs.map((l) => <tr><td>{l.created_at.slice(0, 16).replace('T', ' ')}</td><td>{l.name ?? ''}</td><td>{l.summary}</td></tr>)}</table>
        {logs.length ? null : <p>履歴はありません。</p>}
      </div>
    </Page>,
  );
});

billing.post('/pricing', async (c) => {
  const f = await form(c);
  const launch = f.get('launch_date');
  const paid = f.get('paid_start_date');
  const price = Number(f.get('monthly_price'));
  if (!dateOk(launch) || !dateOk(paid) || paid <= launch) return go(c, 'pricing', 'error', '有料の開始日は、公開日より後の日付にしてください');
  if (!Number.isInteger(price) || price < 0) return go(c, 'pricing', 'error', '月額は0以上の整数で入力してください');
  const tiers = new Map<number, number>();
  for (let i = 0; i < 5; i++) {
    const min = Number(f.get(`min.${i}`));
    const pct = Number(f.get(`pct.${i}`));
    if (!min) continue;
    if (!Number.isInteger(min) || min < 2 || !Number.isInteger(pct) || pct < 0 || pct > 100) return go(c, 'pricing', 'error', '割引は、店舗数が2以上、割引率が0〜100の整数で入力してください');
    if (tiers.has(min)) return go(c, 'pricing', 'error', '同じ店舗数が2回入っています');
    tiers.set(min, pct);
  }
  const old = await loadSettings(c.env.DB);
  const nextPrice = f.get('next_price') === '' ? null : Number(f.get('next_price'));
  const nextFrom = f.get('next_price_from');
  if (old && price > old.monthly_price) return go(c, 'pricing', 'error', '値上げは、「新しい月額」と適用開始日で予約してください');
  if ((nextPrice === null) !== !nextFrom) return go(c, 'pricing', 'error', '新しい月額と適用開始日は、両方を入れてください');
  if (nextPrice !== null) {
    if (!Number.isInteger(nextPrice) || nextPrice < 0 || !dateOk(nextFrom)) return go(c, 'pricing', 'error', '新しい月額と適用開始日を確認してください');
    if (nextPrice > price && nextFrom < addDays(todayOf(c), PRICE_NOTICE_DAYS)) return go(c, 'pricing', 'error', `値上げの適用開始日は、${PRICE_NOTICE_DAYS}日以上先にしてください（オーナーに1か月以上前に知らせるため）`);
  }
  const keepSchedule = nextPrice === null ? null : nextPrice;
  // 変更の内容を、履歴に残す
  const before = await loadTiers(c.env.DB);
  const tiersText = (list: { min_stores: number; discount_percent: number }[]) => [...list].sort((a, b) => a.min_stores - b.min_stores).map((t) => `${t.min_stores}店舗以上${t.discount_percent}%`).join('、') || 'なし';
  const after = [...tiers].map(([min_stores, discount_percent]) => ({ min_stores, discount_percent }));
  const changes: string[] = [];
  if (!old) changes.push(`料金設定を登録（公開日 ${launch}、有料の開始日 ${paid}、月額 ${price}円）`);
  else {
    if (old.launch_date !== launch) changes.push(`公開日：${old.launch_date} → ${launch}`);
    if (old.paid_start_date !== paid) changes.push(`有料の開始日：${old.paid_start_date} → ${paid}`);
    if (old.monthly_price !== price) changes.push(`月額：${old.monthly_price}円 → ${price}円`);
    if ((old.next_price ?? null) !== keepSchedule || (old.next_price_from ?? '') !== nextFrom) changes.push(keepSchedule === null ? '月額の予約を取り消し' : `月額の予約：${nextFrom}の請求から${keepSchedule}円`);
  }
  if (tiersText(before) !== tiersText(after)) changes.push(`グループ割引：${tiersText(before)} → ${tiersText(after)}`);
  const db = c.env.DB;
  try {
    await db.batch([
      db.prepare('INSERT INTO service_settings (id, launch_date, paid_start_date, monthly_price, next_price, next_price_from) VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET launch_date = excluded.launch_date, paid_start_date = excluded.paid_start_date, monthly_price = excluded.monthly_price, next_price = excluded.next_price, next_price_from = excluded.next_price_from')
        .bind(launch, paid, price, keepSchedule, keepSchedule === null ? null : nextFrom),
      db.prepare('DELETE FROM group_discount_tiers'),
      ...(tiers.size ? [insert(db, 'group_discount_tiers', [...tiers].map(([min_stores, discount_percent]) => ({ min_stores, discount_percent })))] : []),
      ...(changes.length ? [insert(db, 'settings_logs', [{ id: crypto.randomUUID(), actor_id: c.get('staff').id, summary: changes.join('。'), created_at: iso() }])] : []),
    ]);
  } catch (e) {
    return go(c, 'pricing', 'error', friendly(e));
  }
  const raise = keepSchedule !== null && keepSchedule > price;
  return go(c, 'pricing', 'ok', raise ? '保存しました。契約中のオーナーへの値上げの予告は、「料金の予告」から送れます（10分おきの自動送信もあります）' : '保存しました');
});

// ---- 契約・請求 ----

type ContractRow = { id: string; sento_id: string; name: string; status: string; next_billing_date: string | null; cancel_scheduled_date: string | null; payer: string; monthly_price: number };
type InvoiceRow = { id: string; name: string; billing_month: string; store_count: number; discount_percent: number; total: number; status: string; failure_reason: string | null; payer: string };
const CONTRACT_STATUS: Record<string, string> = { active: '契約中', past_due: '支払い失敗', canceled: '終了' };
const INVOICE_STATUS: Record<string, string> = { issued: '請求中', paid: '支払い済み', failed: '支払い失敗', draft: '下書き' };

billing.get('/contracts', async (c) => {
  const db = c.env.DB;
  const [contracts, invoices] = await Promise.all([
    all<ContractRow>(db,
      `SELECT c.id, c.sento_id, s.name, c.status, c.next_billing_date, c.cancel_scheduled_date, c.monthly_price, ${PAYER_SQL} AS payer
         FROM contracts c JOIN sento s ON s.id = c.sento_id ORDER BY c.status, c.next_billing_date LIMIT 300`),
    all<InvoiceRow>(db,
      `SELECT i.id, COALESCE(g.name, s.name) AS name, i.billing_month, i.store_count, i.discount_percent, i.total, i.status, i.failure_reason, COALESCE(i.group_id, i.sento_id) AS payer
         FROM invoices i LEFT JOIN owner_groups g ON g.id = i.group_id LEFT JOIN sento s ON s.id = i.sento_id ORDER BY i.issued_at DESC LIMIT 100`),
  ]);
  const active = contracts.filter((x) => x.status === 'active' && !x.cancel_scheduled_date);
  const debug = c.env.ALLOW_DEBUG_CLOCK === '1';
  return c.html(
    <Page title="契約・請求" staff={c.get('staff')} current="contracts" ok={c.req.query('ok')} error={c.req.query('error')}>
      <div class="box">
        <p>契約中 {active.length}店舗　解約予定 {contracts.filter((x) => x.status === 'active' && x.cancel_scheduled_date).length}店舗　支払い失敗 {contracts.filter((x) => x.status === 'past_due').length}店舗</p>
        <form method="post" action="/admin/contracts/run" class="row">
          {debug ? <label>処理する日（開発用）<input type="date" name="at" /></label> : null}
          <button>請求・解約の処理を今すぐ実行</button>
        </form>
        <p class="muted">通常は10分おきに自動で実行されます。</p>
      </div>
      <div class="box scroll">
        <h2>契約</h2>
        <table>
          <tr><th>店舗</th><th>状態</th><th>月額</th><th>次の請求日</th><th>解約予定日</th><th></th></tr>
          {contracts.map((x) => (
            <tr>
              <td><a href={`/admin/stores/${x.sento_id}`}>{x.name}</a></td>
              <td>{CONTRACT_STATUS[x.status] ?? x.status}</td>
              <td>{yen(x.monthly_price)}</td>
              <td>{x.status === 'active' ? x.next_billing_date : ''}</td>
              <td>{x.cancel_scheduled_date ?? ''}</td>
              <td>
                {x.status === 'active' ? (
                  <form method="post" action={`/admin/contracts/${x.sento_id}/${x.cancel_scheduled_date ? 'undo' : 'cancel'}`}>
                    <button>{x.cancel_scheduled_date ? '解約の予定を取り消す' : '解約予定にする'}</button>
                  </form>
                ) : null}
                {x.status === 'past_due' ? <form method="post" action={`/admin/contracts/retry/${x.payer}`}><button>もう一度請求する</button></form> : null}
              </td>
            </tr>
          ))}
        </table>
        {contracts.length ? null : <p>契約はありません。</p>}
      </div>
      <div class="box scroll">
        <h2>請求</h2>
        <table>
          <tr><th>請求先</th><th>対象月</th><th>店舗数</th><th>割引</th><th>合計</th><th>状態</th></tr>
          {invoices.map((i) => (
            <tr>
              <td>{i.name}</td><td>{i.billing_month}</td><td>{i.store_count}</td><td>{i.discount_percent ? `${i.discount_percent}%` : ''}</td><td>{yen(i.total)}</td>
              <td>{INVOICE_STATUS[i.status] ?? i.status}{i.failure_reason ? `：${i.failure_reason}` : ''}</td>
            </tr>
          ))}
        </table>
        {invoices.length ? null : <p>請求はありません。</p>}
      </div>
    </Page>,
  );
});

billing.post('/contracts/run', async (c) => {
  const r = await runBilling(c.env.DB, getProvider(c.env), todayOf(c, (await form(c)).get('at')));
  return go(c, 'contracts', 'ok', `解約 ${r.canceled}件、支払い済み ${r.paid}件、失敗 ${r.failed}件、保留 ${r.skipped}件${r.remaining ? `、残り ${r.remaining}件（次の実行で続けます）` : ''}`);
});
billing.post('/contracts/retry/:payer', async (c) => {
  const r = await retryFailed(c.env.DB, getProvider(c.env), c.req.param('payer'));
  return go(c, 'contracts', r === 'paid' ? 'ok' : 'error', r === 'paid' ? '請求が完了しました' : r === 'failed' ? '支払いに失敗しました' : '対象がありません');
});
billing.post('/contracts/:sid/:op{cancel|undo}', async (c) => {
  const { sid, op } = c.req.param();
  const [row] = await all<{ payer: string }>(c.env.DB, `SELECT ${PAYER_SQL} AS payer FROM sento s WHERE s.id = ?`, sid);
  if (!row) return c.text('見つかりません', 404);
  const today = todayOf(c);
  const n = op === 'cancel' ? await scheduleCancel(c.env.DB, row.payer, [sid], today) : await undoCancel(c.env.DB, row.payer, [sid], today);
  return go(c, 'contracts', n ? 'ok' : 'error', n ? '変更しました' : '変更できる契約がありません');
});

// ---- グループ ----

billing.get('/groups', async (c) => {
  const [groups, members] = await Promise.all([
    all<{ id: string; name: string; billing_contact: string | null }>(c.env.DB, 'SELECT id, name, billing_contact FROM owner_groups ORDER BY name'),
    all<{ id: string; name: string; group_id: string }>(c.env.DB, 'SELECT id, name, group_id FROM sento WHERE group_id IS NOT NULL ORDER BY name_kana'),
  ]);
  return c.html(
    <Page title="グループ" staff={c.get('staff')} current="groups" ok={c.req.query('ok')} error={c.req.query('error')}>
      <p>同じ法人が運営する店舗を、同じグループにします。法人が同じかどうかは、登記などで確認してから紐付けてください。割引率は「料金設定」で変えます。</p>
      <form method="post" action="/admin/groups" class="box row">
        <label>グループ名<input name="name" required /></label>
        <label>請求書の宛先（任意）<input name="billing_contact" /></label>
        <button class="primary">グループを作る</button>
      </form>
      {groups.map((g) => (
        <div class="box">
          <form method="post" action={`/admin/groups/${g.id}`} class="row">
            <label>グループ名<input name="name" value={g.name} required /></label>
            <label>請求書の宛先<input name="billing_contact" value={g.billing_contact ?? ''} /></label>
            <button>保存</button>
          </form>
          <ul>
            {members.filter((m) => m.group_id === g.id).map((m) => (
              <li>{m.name}　<form method="post" action={`/admin/groups/${g.id}/remove/${m.id}`} style="display:inline"><button>外す</button></form></li>
            ))}
          </ul>
          <form method="post" action={`/admin/groups/${g.id}/add`} class="row">
            <label>追加する店舗の ID（銭湯一覧の URL の末尾）<input name="sento_id" required /></label>
            <button>店舗を追加</button>
          </form>
        </div>
      ))}
    </Page>,
  );
});

billing.post('/groups', async (c) => {
  const f = await form(c);
  const name = f.get('name').trim().slice(0, 60);
  if (!name) return go(c, 'groups', 'error', 'グループ名を入力してください');
  await insert(c.env.DB, 'owner_groups', [{ id: crypto.randomUUID(), name, billing_contact: f.get('billing_contact').trim().slice(0, 100) || null }]).run();
  return go(c, 'groups', 'ok', '作りました');
});
billing.post('/groups/:id', async (c) => {
  const f = await form(c);
  const name = f.get('name').trim().slice(0, 60);
  if (!name) return go(c, 'groups', 'error', 'グループ名を入力してください');
  await c.env.DB.prepare('UPDATE owner_groups SET name = ?, billing_contact = ? WHERE id = ?').bind(name, f.get('billing_contact').trim().slice(0, 100) || null, c.req.param('id')).run();
  return go(c, 'groups', 'ok', '保存しました');
});

/** 契約中の店舗を動かすと請求先が変わってしまうので、契約が残っている間は動かせない */
async function hasContract(db: D1Database, sentoId: string) {
  return (await all(db, `SELECT 1 AS x FROM contracts WHERE sento_id = ? AND status IN ('active','past_due')`, sentoId)).length > 0;
}
billing.post('/groups/:id/add', async (c) => {
  const sid = (await form(c)).get('sento_id').trim();
  const [row] = await all<{ group_id: string | null }>(c.env.DB, 'SELECT group_id FROM sento WHERE id = ?', sid);
  if (!row) return go(c, 'groups', 'error', '店舗が見つかりません');
  if (row.group_id) return go(c, 'groups', 'error', 'この店舗はすでにグループに入っています');
  if (await hasContract(c.env.DB, sid)) return go(c, 'groups', 'error', '契約中の店舗は、契約を終えてから追加してください');
  await c.env.DB.prepare('UPDATE sento SET group_id = ? WHERE id = ?').bind(c.req.param('id'), sid).run();
  return go(c, 'groups', 'ok', '追加しました。この店舗のオーナーがいれば、グループのオーナーに切り替えてください');
});
billing.post('/groups/:id/remove/:sid', async (c) => {
  const { id, sid } = c.req.param();
  if (await hasContract(c.env.DB, sid)) return go(c, 'groups', 'error', '契約中の店舗は、契約を終えてから外してください');
  await c.env.DB.prepare('UPDATE sento SET group_id = NULL WHERE id = ? AND group_id = ?').bind(sid, id).run();
  return go(c, 'groups', 'ok', '外しました');
});

// ---- 料金の予告 ----

billing.get('/billing-notices', async (c) => {
  const db = c.env.DB;
  const [settings, logs] = await Promise.all([
    loadSettings(db),
    all<{ sent_at: string; name: string; phone: string | null; kind: string; status: string }>(db,
      `SELECT n.sent_at, s.name, a.phone, n.kind, n.status FROM notification_logs n JOIN sento s ON s.id = n.sento_id LEFT JOIN owner_accounts a ON a.id = n.account_id ORDER BY n.sent_at DESC LIMIT 100`),
  ]);
  const today = todayOf(c);
  const pending = settings ? await pendingNotices(db, '9999') : [];
  const days = settings ? daysBetween(today, settings.paid_start_date) : null;
  return c.html(
    <Page title="料金の予告" staff={c.get('staff')} current="billing-notices" ok={c.req.query('ok')} error={c.req.query('error')}>
      <div class="box">
        {settings ? <p>有料の開始日は {settings.paid_start_date}（あと{days}日）。予告は、開始の{NOTICE_DAYS}日前から自動で送ります（契約済みのオーナーには送りません）。</p> : <p>先に「料金設定」を登録してください。</p>}
        <p>まだ送っていないオーナー：{pending.length}人　{getNotifier(c.env) ? '' : '（SMS の送信が未設定のため、送れません）'}</p>
        <form method="post" action="/admin/billing-notices/send"><button class="primary">今すぐ送る（10人まで）</button></form>
      </div>
      {settings?.next_price != null && settings.next_price > settings.monthly_price ? (
        <div class="box">
          <p>値上げの予約があります：{settings.next_price_from} の請求から {settings.next_price}円（現在 {settings.monthly_price}円）。契約中のオーナーに、1回だけ送ります。</p>
          <form method="post" action="/admin/billing-notices/send-price"><button class="primary">値上げの予告を送る（10人まで）</button></form>
        </div>
      ) : null}
      <div class="box scroll">
        <h2>送った記録</h2>
        <table>
          <tr><th>日時</th><th>店舗</th><th>送り先</th><th>内容</th><th>結果</th></tr>
          {logs.map((l) => <tr><td>{l.sent_at}</td><td>{l.name}</td><td>{l.phone}</td><td>{{ paid_start: '有料の開始', price_change: '値上げ', payment_failed: '支払い失敗' }[l.kind]}</td><td>{l.status === 'sent' ? '送信' : '失敗'}</td></tr>)}
        </table>
        {logs.length ? null : <p>記録はありません。</p>}
      </div>
    </Page>,
  );
});

billing.post('/billing-notices/send-price', async (c) => {
  const notifier = getNotifier(c.env);
  if (!notifier) return go(c, 'billing-notices', 'error', 'SMS の送信が未設定のため、送れません');
  const r = await sendPriceNotices(c.env.DB, notifier, 10);
  return go(c, 'billing-notices', r.failed ? 'error' : 'ok', `送信 ${r.sent}件、失敗 ${r.failed}件`);
});

billing.post('/billing-notices/send', async (c) => {
  const notifier = getNotifier(c.env);
  if (!notifier) return go(c, 'billing-notices', 'error', 'SMS の送信が未設定のため、送れません');
  const settings = await loadSettings(c.env.DB);
  if (!settings) return go(c, 'billing-notices', 'error', '先に料金設定を登録してください');
  const r = await sendNotices(c.env.DB, notifier, todayOf(c), 10);
  return go(c, 'billing-notices', r.failed ? 'error' : 'ok', `送信 ${r.sent}件、失敗 ${r.failed}件。開始の${NOTICE_DAYS}日前より早い間は、送りません`);
});
