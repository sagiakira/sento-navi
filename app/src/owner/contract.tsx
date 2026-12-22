// 契約・請求：申し込み、解約、支払い方法の変更、請求書
import { Hono } from 'hono';
import { iso } from '../admin/auth';
import { all, insert } from '../admin/data';
import { form } from '../admin/ui';
import {
  APPLY_OPEN_DAYS, PAYER_SQL, applyContracts, daysBetween, loadSettings, loadTiers, nextQuote, retryFailed, scheduleCancel, undoCancel,
} from '../lib/billing';
import { getProvider } from '../lib/pay';
import { clockOf } from './dashboard';
import { Page, type Ctx, type OwnerEnv } from './ui';

export const contract = new Hono<OwnerEnv>();

/**
 * 支払い主。グループのオーナーはグループ、単独のオーナーは自分の店舗。
 * グループに入っている店舗の単独オーナーは、契約を操作できない（グループのオーナーが管理する）。
 */
function payerOf(c: Ctx): { id: string; stores: { id: string; name: string }[] } {
  const o = c.get('owner');
  const stores = c.get('stores');
  if (o.role === 'group_owner') return { id: o.group_id!, stores };
  return { id: c.get('store').id, stores };
}

const back = (c: Ctx, key: 'ok' | 'error', message: string) => c.redirect(`/owner/s/${c.get('store').id}/contract?${key}=${encodeURIComponent(message)}`, 303);
const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const STATUS = { issued: '請求中', paid: '支払い済み', failed: '支払い失敗', draft: '下書き' } as const;

type Row = { sento_id: string; status: string; next_billing_date: string | null; cancel_scheduled_date: string | null };
type Invoice = { id: string; billing_month: string; store_count: number; discount_percent: number; subtotal: number; total: number; status: keyof typeof STATUS; failure_reason: string | null };

contract.get('/contract', async (c) => {
  const db = c.env.DB;
  const store = c.get('store');
  const today = clockOf(c).date;
  const payer = payerOf(c);
  const [settings, tiers] = await Promise.all([loadSettings(db), loadTiers(db)]);
  const groupedOwner = c.get('owner').role === 'owner' && !!(await all(db, 'SELECT 1 AS x FROM sento WHERE id = ? AND group_id IS NOT NULL', store.id)).length;
  const [rows, invoices, price] = await Promise.all([
    all<Row>(db, `SELECT sento_id, status, next_billing_date, cancel_scheduled_date FROM contracts c WHERE status IN ('active','past_due') AND sento_id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(payer.stores.map((s) => s.id))),
    all<Invoice>(db, `SELECT id, billing_month, store_count, discount_percent, subtotal, total, status, failure_reason FROM invoices WHERE COALESCE(group_id, sento_id) = ? ORDER BY billing_month DESC LIMIT 24`, payer.id),
    nextQuote(db, payer.id, tiers, settings?.monthly_price ?? 0),
  ]);
  const isGroup = payer.stores.length > 1 || c.get('owner').role === 'group_owner';
  const by = (id: string) => rows.find((r) => r.sento_id === id);
  const open = !!settings && daysBetween(today, settings.paid_start_date) <= APPLY_OPEN_DAYS;
  const free = !!settings && today < settings.paid_start_date;
  const base = `/owner/s/${store.id}/contract`;
  const hasCard = rows.length > 0;

  return c.html(
    <Page title="契約・請求" store={store} stores={c.get('stores')} current="contract" ok={c.req.query('ok')} error={c.req.query('error')}>
      {!settings ? <div class="box">料金の設定がまだありません。</div> : (
        <div class="box">
          <h2>料金</h2>
          <p>月額 <b>{yen(settings.monthly_price)}</b>（税込）／1店舗。有料の開始は <b>{settings.paid_start_date}</b>。</p>
          {settings.next_price != null && settings.next_price_from ? <p class="warn">{settings.next_price_from} の請求から、月額が {yen(settings.next_price)} に{settings.next_price > settings.monthly_price ? '変わります' : '下がります'}。</p> : null}
          {free ? <p>それまでは無料で、全機能が使えます。契約しなくても、請求はありません。</p> : null}
          <p>契約しない場合は、{free ? '開始日から' : ''}基本の掲載（店名・住所・電話・営業時間・臨時休業日・料金・設備・地図）だけになります。紹介文・写真・お知らせ・イベントは公開されません。登録したデータは残り、契約すれば元どおり表示されます。</p>
          {isGroup && tiers.length ? <p>グループ割引：{[...tiers].reverse().map((t) => `${t.min_stores}店舗以上 ${t.discount_percent}%引き`).join('、')}</p> : null}
        </div>
      )}
      {groupedOwner ? <div class="warn">この店舗はグループに入っています。契約と請求は、グループのオーナーの画面で操作します。</div> : null}

      {settings && !groupedOwner ? (
        <div class="box">
          <h2>店舗ごとの契約</h2>
          {!open ? <p class="muted">申し込みは、有料の開始の{APPLY_OPEN_DAYS}日前（{settings.paid_start_date} の前の日付）から受け付けます。</p> : null}
          <form method="post" action={`${base}/apply`}>
            <table>
              {payer.stores.map((s) => {
                const r = by(s.id);
                return (
                  <tr>
                    <td>{!r && open ? <input type="checkbox" name="sento" value={s.id} aria-label={`${s.name}を申し込む`} /> : null}</td>
                    <td>{s.name}</td>
                    <td>
                      {!r ? '未契約' : r.status === 'past_due' ? '支払い失敗' : r.cancel_scheduled_date ? `解約予定（${r.cancel_scheduled_date} に終了）` : `契約中（次の請求日 ${r.next_billing_date}）`}
                    </td>
                  </tr>
                );
              })}
            </table>
            {open && payer.stores.some((s) => !by(s.id)) ? <p><button class="primary big">選んだ店舗を申し込む（カードを登録）</button></p> : null}
          </form>
          {rows.some((r) => r.status === 'active' && !r.cancel_scheduled_date) ? (
            <form method="post" action={`${base}/cancel`} onsubmit="return confirm('選んだ店舗を解約します。次の請求日に契約が終わり、それまでは全機能を使えます。よろしいですか？')">
              <p>解約する店舗：{payer.stores.filter((s) => by(s.id)?.status === 'active' && !by(s.id)?.cancel_scheduled_date).map((s) => (
                <label class="check"><input type="checkbox" name="sento" value={s.id} />{s.name}</label>
              ))}</p>
              <button>解約する</button>
            </form>
          ) : null}
          {rows.some((r) => r.cancel_scheduled_date) ? (
            <form method="post" action={`${base}/undo`}>
              <p>解約の予定を取り消す：{payer.stores.filter((s) => by(s.id)?.cancel_scheduled_date).map((s) => (
                <label class="check"><input type="checkbox" name="sento" value={s.id} />{s.name}</label>
              ))}</p>
              <button>解約の予定を取り消す</button>
            </form>
          ) : null}
        </div>
      ) : null}

      {hasCard && !groupedOwner ? (
        <div class="box">
          <h2>次回の請求額と支払い方法</h2>
          <p>{nextCount(price)}</p>
          <form method="post" action={`${base}/card`}><button>支払い方法（カード）を変える</button></form>
          {rows.some((r) => r.status === 'past_due') ? <p class="ng">支払いに失敗しています。カードを変えると、もう一度請求します。</p> : null}
        </div>
      ) : null}

      <div class="box">
        <h2>請求書</h2>
        {invoices.length ? (
          <table>
            <tr><th>対象月</th><th>金額</th><th>状態</th><th></th></tr>
            {invoices.map((i) => (
              <tr>
                <td>{i.billing_month}</td>
                <td>{yen(i.total)}{i.discount_percent ? `（${i.store_count}店舗、${i.discount_percent}%引き）` : ''}</td>
                <td>{STATUS[i.status] ?? i.status}{i.failure_reason ? `：${i.failure_reason}` : ''}</td>
                <td><a href={`${base}/invoices/${i.id}`} target="_blank">請求書を開く</a></td>
              </tr>
            ))}
          </table>
        ) : <p>請求はまだありません。</p>}
      </div>
      <p class="muted"><a href="/legal/tokushoho" target="_blank">特定商取引法に基づく表記</a></p>
    </Page>,
  );
});

function nextCount(q: { storeCount: number; subtotal: number; discount: number; total: number }): string {
  if (!q.storeCount) return '解約の予定を除くと、次回の請求はありません。';
  return `次回は ${q.storeCount}店舗で ${yen(q.total)}${q.discount ? `（${yen(q.subtotal)} から ${q.discount}%引き）` : ''} です。解約予定の店舗は含みません。`;
}

/** カード登録の画面へ送る。戻ってきたら /contract/return で続きをする */
async function startCheckout(c: Ctx, purpose: 'apply' | 'update_card', sentoIds: string[]) {
  const provider = getProvider(c.env);
  if (!provider) return back(c, 'error', '決済の設定がまだ済んでいません');
  const ref = crypto.randomUUID();
  await insert(c.env.DB, 'checkouts', [{ id: ref, account_id: c.get('owner').id, purpose, sento_ids: JSON.stringify(sentoIds), created_at: iso() }]).run();
  const returnUrl = `${new URL(c.req.url).origin}/owner/s/${c.get('store').id}/contract/return`;
  return c.redirect((await provider.startCardRegistration({ returnUrl, ref })).url, 303);
}

const ensureOwn = (c: Ctx, ids: string[]) => {
  const own = new Set(payerOf(c).stores.map((s) => s.id));
  return ids.length > 0 && ids.every((id) => own.has(id));
};
const blocked = async (c: Ctx) => c.get('owner').role === 'owner' && (await all(c.env.DB, 'SELECT 1 AS x FROM sento WHERE id = ? AND group_id IS NOT NULL', c.get('store').id)).length > 0;

contract.post('/contract/apply', async (c) => {
  const ids = (await form(c)).all('sento');
  const settings = await loadSettings(c.env.DB);
  if (await blocked(c)) return back(c, 'error', 'グループの契約は、グループのオーナーが操作します');
  if (!settings || daysBetween(clockOf(c).date, settings.paid_start_date) > APPLY_OPEN_DAYS) return back(c, 'error', 'まだ申し込みを受け付けていません');
  if (!ensureOwn(c, ids)) return back(c, 'error', '申し込む店舗を選んでください');
  return startCheckout(c, 'apply', ids);
});
contract.post('/contract/card', async (c) => {
  if (await blocked(c)) return back(c, 'error', 'グループの契約は、グループのオーナーが操作します');
  return startCheckout(c, 'update_card', []);
});

contract.get('/contract/return', async (c) => {
  const db = c.env.DB;
  const provider = getProvider(c.env);
  const query = new URL(c.req.url).searchParams;
  const [pending] = await all<{ id: string; purpose: 'apply' | 'update_card'; sento_ids: string }>(db,
    'SELECT id, purpose, sento_ids FROM checkouts WHERE id = ? AND account_id = ? AND used_at IS NULL AND created_at > ?',
    query.get('ref') ?? '', c.get('owner').id, new Date(Date.now() - 3_600_000).toISOString());
  if (!provider || !pending) return back(c, 'error', 'カードの登録をやり直してください');
  const result = await provider.finishCardRegistration(query);
  if (!result) return back(c, 'error', 'カードを登録できませんでした。もう一度お試しください');
  await db.prepare('UPDATE checkouts SET used_at = ? WHERE id = ?').bind(iso(), pending.id).run();
  const payer = payerOf(c);
  const today = clockOf(c).date;

  if (pending.purpose === 'update_card') {
    await db.prepare(`UPDATE contracts SET payment_customer_id = ? WHERE status IN ('active','past_due') AND sento_id IN (SELECT s.id FROM sento s WHERE ${PAYER_SQL} = ?)`).bind(result.customerId, payer.id).run();
    const retried = await retryFailed(db, provider, payer.id);
    return back(c, retried === 'failed' ? 'error' : 'ok', retried === 'paid' ? 'カードを変えて、請求が完了しました。' : retried === 'failed' ? 'カードを変えましたが、支払いに失敗しました。' : 'カードを変えました。');
  }
  const ids = JSON.parse(pending.sento_ids) as string[];
  if (!ensureOwn(c, ids)) return back(c, 'error', '申し込めない店舗が含まれています');
  const r = await applyContracts(db, provider, payer.id, ids, result.customerId, today);
  if (r.error) return back(c, 'error', r.error);
  if (r.billed?.failed) return back(c, 'error', '申し込みましたが、支払いに失敗しました。カードを変えてください');
  return back(c, 'ok', `申し込みました。最初の請求日は ${r.firstBillingDate} です。`);
});

contract.post('/contract/cancel', async (c) => {
  const ids = (await form(c)).all('sento');
  if (await blocked(c) || !ensureOwn(c, ids)) return back(c, 'error', '解約する店舗を選んでください');
  const n = await scheduleCancel(c.env.DB, payerOf(c).id, ids, clockOf(c).date);
  return back(c, n ? 'ok' : 'error', n ? `${n}店舗を解約予定にしました。次の請求日に終了します。それまでは、すべての機能を使えます。` : '解約できる店舗がありません');
});
contract.post('/contract/undo', async (c) => {
  const ids = (await form(c)).all('sento');
  if (await blocked(c) || !ensureOwn(c, ids)) return back(c, 'error', '店舗を選んでください');
  const n = await undoCancel(c.env.DB, payerOf(c).id, ids, clockOf(c).date);
  return back(c, n ? 'ok' : 'error', n ? '解約の予定を取り消しました。' : '取り消せる予定がありません');
});

contract.get('/contract/invoices/:id', async (c) => {
  const payer = payerOf(c);
  const [invoice] = await all<Invoice & { billing_date: string | null; paid_at: string | null }>(c.env.DB,
    'SELECT * FROM invoices WHERE id = ? AND COALESCE(group_id, sento_id) = ?', c.req.param('id'), payer.id);
  if (!invoice) return c.text('ページが見つかりません', 404);
  const items = await all<{ name: string; amount: number }>(c.env.DB, 'SELECT s.name, i.amount FROM invoice_items i JOIN sento s ON s.id = i.sento_id WHERE i.invoice_id = ? ORDER BY s.name_kana', invoice.id);
  return c.html(
    <Page title={`請求書 ${invoice.billing_month}`}>
      <div class="box">
        <p>請求日：{invoice.billing_date}　状態：{STATUS[invoice.status]}{invoice.paid_at ? `（${invoice.paid_at.slice(0, 10)}）` : ''}</p>
        <table>
          <tr><th>店舗</th><th>金額（税込）</th></tr>
          {items.map((i) => <tr><td>{i.name}</td><td>{yen(i.amount)}</td></tr>)}
        </table>
        <p>{invoice.store_count}店舗　小計 {yen(invoice.subtotal)}{invoice.discount_percent ? `　グループ割引 ${invoice.discount_percent}%` : ''}</p>
        <p><b>合計 {yen(invoice.total)}（税込）</b></p>
        <button onclick="window.print()">印刷・PDFにする</button>
      </div>
    </Page>,
  );
});
