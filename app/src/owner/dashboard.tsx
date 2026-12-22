// ダッシュボードと臨時休業日
import { Hono } from 'hono';
import { all, save, snapshot } from '../admin/data';
import { form } from '../admin/ui';
import { addDays, jstClock, judge, type Clock, type HoursRow } from '../lib/hours';
import { APPLY_OPEN_DAYS, daysBetween } from '../lib/billing';
import { Page, type Ctx, type OwnerEnv, type Store } from './ui';

export const dashboard = new Hono<OwnerEnv>();

export function clockOf(c: Ctx): Clock {
  const at = c.env.ALLOW_DEBUG_CLOCK === '1' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(c.req.query('at') ?? '') : null;
  return at ? { date: at[1]!, minutes: Number(at[2]) * 60 + Number(at[3]) } : jstClock(new Date());
}

/** 2年目以降で有効な契約がなければ、基本の掲載だけ */
export async function contractState(db: D1Database, sentoId: string, today: string) {
  const [settings] = await all<{ paid_start_date: string; monthly_price: number }>(db, 'SELECT paid_start_date, monthly_price FROM service_settings WHERE id = 1');
  const [contract] = await all<{ status: string; cancel_scheduled_date: string | null; next_billing_date: string | null }>(db,
    `SELECT status, cancel_scheduled_date, next_billing_date FROM contracts WHERE sento_id = ? AND status IN ('active','past_due') ORDER BY status LIMIT 1`, sentoId);
  const active = contract?.status === 'active';
  const limited = !!settings && today >= settings.paid_start_date && !active;
  const freeDays = settings && today < settings.paid_start_date ? daysBetween(today, settings.paid_start_date) : null;
  return {
    limited, freeDays, started: !!settings, contracted: active, pastDue: contract?.status === 'past_due',
    cancelOn: contract?.cancel_scheduled_date ?? null, nextBilling: contract?.next_billing_date ?? null,
    paidStart: settings?.paid_start_date ?? null, price: settings?.monthly_price ?? null,
    canApply: !!settings && freeDays !== null ? freeDays <= APPLY_OPEN_DAYS : !!settings,
  };
}

/** お知らせの見出しにある「12/30」のような日付が、過ぎているか */
export function isOutdated(title: string, publishedAt: string, today: string): boolean {
  const m = /(\d{1,2})\/(\d{1,2})/.exec(title);
  if (!m) return false;
  const year = Number(publishedAt.slice(0, 4));
  let date = `${year}-${m[1]!.padStart(2, '0')}-${m[2]!.padStart(2, '0')}`;
  if (date < publishedAt.slice(0, 10)) date = `${year + 1}${date.slice(4)}`;
  return date < today;
}

type Review = { needs: string[]; missing: string[]; notices: { title: string; published_at: string }[] };

/**
 * 対応が必要なことと、情報の不足や古さ。
 * 店舗が増えてもクエリの数が変わらないように、まとめて読む（無料プランは1回の処理で50まで）。
 */
async function reviewAll(c: Ctx, stores: Store[], today: string): Promise<Map<string, Review>> {
  const db = c.env.DB;
  const ids = JSON.stringify(stores.map((s) => s.id));
  const IN = 'IN (SELECT value FROM json_each(?))';
  const [sentos, staffLogs, notices] = await Promise.all([
    all<{ id: string; description: string | null; adult_price: number | null; updated_at: string; photos: number; logged_at: string | null }>(db,
      `SELECT id, description, adult_price, updated_at, (SELECT COUNT(*) FROM photos p WHERE p.sento_id = sento.id) AS photos,
              (SELECT MAX(created_at) FROM update_logs l WHERE l.sento_id = sento.id) AS logged_at FROM sento WHERE id ${IN}`, ids),
    all<{ sento_id: string; summary: string; created_at: string }>(db,
      `SELECT sento_id, summary, created_at FROM update_logs WHERE sento_id ${IN} AND actor_type <> 'owner' AND status = 'applied' AND summary <> '新規登録' ORDER BY created_at DESC`, ids),
    all<{ sento_id: string; title: string; published_at: string }>(db,
      `SELECT sento_id, title, published_at FROM notices WHERE sento_id ${IN} AND status = 'published' ORDER BY is_pinned DESC, published_at DESC`, ids),
  ]);
  return new Map(stores.map((s) => {
    const sento = sentos.find((x) => x.id === s.id)!;
    const own = notices.filter((n) => n.sento_id === s.id);
    const needs: string[] = [];
    if (!s.owner_confirmed_at) needs.push('初期の情報をご確認ください。直して保存するか、下の「内容に間違いはありません」を押してください。');
    else for (const l of staffLogs.filter((l) => l.sento_id === s.id && l.created_at > s.owner_confirmed_at!).slice(0, 5)) needs.push(`運営が変更しました：${l.summary}`);
    const missing: string[] = [];
    if (!sento.photos) missing.push('写真がありません');
    if (!sento.description) missing.push('紹介文が空欄です');
    if (sento.adult_price == null) missing.push('料金が空欄です');
    for (const n of own) if (isOutdated(n.title, n.published_at, today)) missing.push(`日付を過ぎたお知らせがあります：${n.title}`);
    const last = [sento.logged_at, sento.updated_at].filter(Boolean).sort().at(-1)!;
    if (last.slice(0, 10) < addDays(today, -60)) missing.push('60日以上、情報が更新されていません');
    return [s.id, { needs, missing, notices: own }];
  }));
}

dashboard.get('/', async (c) => {
  const s = c.get('store');
  const db = c.env.DB;
  const clock = clockOf(c);
  const month = clock.date.slice(0, 7);
  const lastMonth = addDays(`${month}-01`, -1).slice(0, 7);
  const [hours, closures, holidays, [sento], events, stats, reviews, contract] = await Promise.all([
    all<HoursRow>(db, 'SELECT * FROM business_hours WHERE sento_id = ?', s.id),
    all<{ date: string }>(db, 'SELECT date FROM temporary_closures WHERE sento_id = ? AND date >= ? ORDER BY date', s.id, addDays(clock.date, -1)),
    all<{ date: string; name: string }>(db, 'SELECT date, name FROM holidays'),
    all<{ hours_mode: 'grouped' | 'daily' }>(db, 'SELECT hours_mode FROM sento WHERE id = ?', s.id),
    all<{ title: string; event_date: string; event_end_date: string | null }>(db,
      `SELECT title, event_date, event_end_date FROM events WHERE sento_id = ? AND status = 'published' AND COALESCE(event_end_date, event_date) >= ? ORDER BY event_date LIMIT 20`, s.id, clock.date),
    all<{ month: string; views: number; tel: number; map: number }>(db,
      `SELECT substr(date, 1, 7) AS month, SUM(page_views) AS views, SUM(tel_taps) AS tel, SUM(map_taps) AS map FROM page_daily_stats WHERE sento_id = ? AND date >= ? GROUP BY 1`, s.id, `${lastMonth}-01`),
    reviewAll(c, c.get('stores'), clock.date),
    contractState(db, s.id, clock.date),
  ]);
  const { status, today } = judge(clock, {
    rows: hours, mode: sento!.hours_mode, holidays: new Map(holidays.map((h) => [h.date, h.name])), temporaryClosures: new Set(closures.map((x) => x.date)),
  });
  const mine = reviews.get(s.id)!;
  const others = c.get('stores').filter((x) => x.id !== s.id).map((x) => ({ store: x, ...reviews.get(x.id)! }));
  const label = { open: '今営業中', outside: '営業時間外', closed: '本日定休日', temporary: '臨時休業', unknown: '営業時間が未登録' }[status];
  const upcoming = closures.filter((x) => x.date >= clock.date);
  const clash = events.filter((e) => upcoming.some((x) => x.date >= e.event_date && x.date <= (e.event_end_date ?? e.event_date)));
  const num = (m: string, key: 'views' | 'tel' | 'map') => stats.find((x) => x.month === m)?.[key] ?? 0;
  const base = `/owner/s/${s.id}`;

  return c.html(
    <Page title="ホーム" store={s} stores={c.get('stores')} current="" ok={c.req.query('ok')} error={c.req.query('error')}>
      {s.status === 'closed' ? <div class="ng">運営により「閉店」に設定されています。検索サイトには表示されません。</div> : null}
      {contract.limited ? <div class="warn">この店舗は未契約です。公開ページは基本の掲載だけで、お知らせ・イベント・写真・紹介文は表示されません。登録した内容は残っています。</div> : null}

      <div class="box">
        <h2>今日の公開ページの表示（{Number(clock.date.slice(5, 7))}/{Number(clock.date.slice(8))}）</h2>
        <div class="status">{label}</div>
        {today ? <div>本日の営業時間 {today.open}〜{today.close}</div> : null}
        <form method="post" action={`${base}/closure`} class="row">
          <label>臨時休業日<input type="date" name="date" value={clock.date} min={clock.date} required /></label>
          <button class="primary" name="action" value="add">臨時休業にする</button>
        </form>
        {upcoming.map((x) => (
          <form method="post" action={`${base}/closure`} class="row">
            <input type="hidden" name="date" value={x.date} />
            <b>{x.date} は臨時休業</b><button name="action" value="remove">取り消す</button>
          </form>
        ))}
        {clash.map((e) => <div class="warn">臨時休業の日にイベント「{e.title}」があります。中止する場合は<a href={`${base}/events`}>イベント</a>から設定してください。</div>)}
        <a class="button" href={`${base}/notices`}>お知らせも書く</a>
      </div>

      <div class="box">
        <h2>対応が必要なこと</h2>
        {mine.needs.length ? <ul>{mine.needs.map((n) => <li>{n}</li>)}</ul> : <p>ありません。</p>}
        {mine.needs.length ? (
          <form method="post" action={`${base}/confirm`}>
            <button class="primary big">内容に間違いはありません</button>
          </form>
        ) : null}
        {contract.pastDue ? <p class="ng">支払いに失敗しています。<a href={`${base}/contract`}>契約・請求</a>で支払い方法を変えてください。それまでは基本の掲載だけになります。</p> : null}
        {contract.cancelOn ? <p class="warn">解約の予定です。{contract.cancelOn} に契約が終わります。<a href={`${base}/contract`}>契約・請求</a>で取り消せます。</p> : null}
        {contract.limited ? <p class="muted">確認した後も、契約するまでは公開ページの「お店の確認前の情報です」の表示が残ります。</p> : null}
        <p><a href={`/sento/${s.id}`} target="_blank">公開ページを開いて確かめる</a></p>
      </div>

      <div class="box">
        <h2>情報の不足や古さ</h2>
        {mine.missing.length ? <ul>{mine.missing.map((n) => <li>{n}</li>)}</ul> : <p>不足はありません。</p>}
      </div>

      {others.length ? (
        <div class="box">
          <h2>他の店舗の対応・不足</h2>
          <ul>{others.map((x) => <li><a href={`/owner/s/${x.store.id}`}>{x.store.name}</a>：対応 {x.needs.length}件、不足 {x.missing.length}件</li>)}</ul>
        </div>
      ) : null}

      <div class="box">
        <h2>利用者の反応</h2>
        <table>
          <tr><th></th><th>今月</th><th>前月</th></tr>
          {([['ページの閲覧', 'views'], ['電話ボタン', 'tel'], ['地図を開いた', 'map']] as const).map(([l, k]) => <tr><th>{l}</th><td>{num(month, k)}回</td><td>{num(lastMonth, k)}回</td></tr>)}
        </table>
      </div>

      <div class="box">
        <h2>これからの予定</h2>
        {events.length ? <ul>{events.slice(0, 3).map((e) => <li>{e.event_date} {e.title}</li>)}</ul> : <p>予定のイベントはありません。</p>}
        <h2>公開中のお知らせ</h2>
        {mine.notices.length ? <ul>{mine.notices.map((n) => <li>{n.title}</li>)}</ul> : <p>ありません。</p>}
      </div>

      <div class="box">
        <h2>契約の状況</h2>
        {!contract.started ? <p>無料期間です。</p> : contract.freeDays != null ? <p>無料期間は、あと{contract.freeDays}日です（{contract.paidStart}まで）。{contract.canApply ? '申し込みを受け付けています。' : ''}</p> : <p>{contract.contracted ? `契約中です。次の請求日は${contract.nextBilling}です。` : contract.pastDue ? '支払いに失敗しています。' : '契約していません。'}</p>}
        <p><a class="button" href={`${base}/contract`}>契約・請求を見る</a></p>
      </div>
    </Page>,
  );
});

dashboard.post('/closure', async (c) => {
  const s = c.get('store');
  const f = await form(c);
  const date = f.get('date');
  const go = (key: 'ok' | 'error', m: string) => c.redirect(`/owner/s/${s.id}?${key}=${encodeURIComponent(m)}`, 303);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return go('error', '日付を選んでください');
  const current = String((await snapshot(c.env.DB, s.id, 'hours')).temporary ?? '').split(',').filter((d) => d && d !== date);
  const add = f.get('action') === 'add';
  if (add) current.push(date);
  await save(c.env.DB, s.id, 'hours', { temporary: current.sort().join(',') || null }, { type: 'owner', id: c.get('owner').id });
  return go('ok', add ? `${date} を臨時休業にしました。公開ページと検索に反映されています。` : `${date} の臨時休業を取り消しました。`);
});
