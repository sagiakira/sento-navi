// 契約・請求・解約・予告。日付（today）は引数で受け取るので、日付を進めてテストできる。
// 無料プランの D1 は1回の処理で50クエリまでなので、1回に扱う支払い主の数を絞り、残りは次の定期実行に回す。
import { iso } from '../admin/auth';
import { all, insert } from '../admin/data';
import { addDays } from './hours';
import type { Notifier, PaymentProvider } from './pay';

/** 申し込みを受け付け始めるのは、有料の開始のこの日数前から */
export const APPLY_OPEN_DAYS = 60;
/** 料金の予告を送るのは、有料の開始のこの日数前から（1か月以上前） */
export const NOTICE_DAYS = 45;
/** 1回の定期実行で請求する支払い主の数 */
export const PAYERS_PER_RUN = 5;

export type Settings = { launch_date: string; paid_start_date: string; monthly_price: number; next_price: number | null; next_price_from: string | null };
/** 値上げは、適用開始日のこの日数前までに決めて、知らせる */
export const PRICE_NOTICE_DAYS = 31;
export type Tier = { min_stores: number; discount_percent: number };
export type Contract = {
  id: string; sento_id: string; status: 'active' | 'past_due' | 'canceled'; monthly_price: number; started_at: string; canceled_at: string | null;
  next_billing_date: string | null; cancel_scheduled_date: string | null; payment_customer_id: string | null; billing_day: number | null;
};

export const loadSettings = async (db: D1Database): Promise<Settings | null> =>
  (await all<Settings>(db, 'SELECT launch_date, paid_start_date, monthly_price, next_price, next_price_from FROM service_settings WHERE id = 1'))[0] ?? null;
export const loadTiers = (db: D1Database) => all<Tier>(db, 'SELECT min_stores, discount_percent FROM group_discount_tiers ORDER BY min_stores DESC');

export function discountFor(tiers: Tier[], stores: number): number {
  return tiers.find((t) => stores >= t.min_stores)?.discount_percent ?? 0;
}

/** 税込の金額。割引は1円未満を切り捨てる */
export function quote(prices: number[], tiers: Tier[]) {
  const subtotal = prices.reduce((a, b) => a + b, 0);
  const discount = prices.length ? discountFor(tiers, prices.length) : 0;
  return { storeCount: prices.length, subtotal, discount, total: Math.floor((subtotal * (100 - discount)) / 100) };
}

/** date の n か月後。day（請求日）が月末を超える月は、その月の末日にする */
export function addMonths(date: string, n: number, day = Number(date.slice(8))): string {
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return `${d.toISOString().slice(0, 8)}${String(Math.min(day, last)).padStart(2, '0')}`;
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** 支払い主：グループに入っていればグループ、そうでなければ店舗 */
export const PAYER_SQL = 'COALESCE(s.group_id, s.id)';

const IDS = 'IN (SELECT value FROM json_each(?))';

const syncPlan = (db: D1Database, ids: string[]) =>
  db.prepare(
    `UPDATE sento SET hp_plan_status = CASE WHEN EXISTS (SELECT 1 FROM contracts c WHERE c.sento_id = sento.id AND c.status = 'active') THEN 'contracted' ELSE 'none' END
      WHERE id ${IDS}`,
  ).bind(JSON.stringify(ids));

const log = (db: D1Database, sentoId: string, summary: string) =>
  insert(db, 'update_logs', [{ id: crypto.randomUUID(), sento_id: sentoId, kind: 'contract', summary, actor_type: 'import', actor_id: null, needs_review: 0, created_at: iso() }]);

// ---- 請求 ----

type Due = { id: string; sento_id: string; payer: string; next_billing_date: string; billing_day: number | null; payment_customer_id: string | null };
type InvoiceRow = { id: string; status: string; total: number; billing_month: string };

/** 支払い主に1件の請求を作って（または前回の続きから）カードに請求する */
async function chargePayer(db: D1Database, provider: PaymentProvider | null, payer: string, items: Due[], settings: Settings, tiers: Tier[]): Promise<'paid' | 'failed' | 'skipped'> {
  const month = items.map((i) => i.next_billing_date).sort()[0]!.slice(0, 7);
  const [existing] = await all<InvoiceRow>(db, 'SELECT id, status, total, billing_month FROM invoices WHERE COALESCE(group_id, sento_id) = ? AND billing_month = ?', payer, month);
  if (existing?.status === 'paid') return 'skipped';

  let invoice = existing;
  const isGroup = (await all(db, 'SELECT 1 AS x FROM owner_groups WHERE id = ?', payer)).length > 0;
  if (!invoice) {
    const q = quote(items.map(() => settings.monthly_price), tiers);
    const id = crypto.randomUUID();
    await db.batch([
      insert(db, 'invoices', [{
        id, group_id: isGroup ? payer : null, sento_id: isGroup ? null : payer, billing_month: month, billing_date: items[0]!.next_billing_date,
        store_count: q.storeCount, discount_percent: q.discount, subtotal: q.subtotal, total: q.total, status: 'issued', issued_at: iso(),
      }]),
      // 割引後の金額を店舗数で割って内訳にする（端数は先頭の店舗に寄せる）
      insert(db, 'invoice_items', items.map((i, n) => ({
        invoice_id: id, sento_id: i.sento_id,
        amount: Math.floor(q.total / items.length) + (n === 0 ? q.total % items.length : 0),
      }))),
      db.prepare(`UPDATE contracts SET monthly_price = ? WHERE id ${IDS}`).bind(settings.monthly_price, JSON.stringify(items.map((i) => i.id))),
    ]);
    invoice = { id, status: 'issued', total: q.total, billing_month: month };
  }

  const customerId = items.find((i) => i.payment_customer_id)?.payment_customer_id;
  let result: Awaited<ReturnType<PaymentProvider['charge']>>;
  if (invoice.total === 0) result = { ok: true, chargeId: 'free' };
  else if (!provider || !customerId) return 'skipped';
  else result = await provider.charge({ customerId, amount: invoice.total, idempotencyKey: invoice.id, description: `銭湯ナビ ${month}分` });

  const ids = JSON.stringify(items.map((i) => i.id));
  if (result.ok) {
    const next = JSON.stringify(items.map((i) => ({ id: i.id, d: addMonths(i.next_billing_date, 1, i.billing_day ?? undefined) })));
    await db.batch([
      db.prepare(`UPDATE invoices SET status = 'paid', paid_at = ?, charge_id = ?, failure_reason = NULL WHERE id = ?`).bind(iso(), result.chargeId, invoice.id),
      db.prepare(
        `UPDATE contracts SET status = 'active', next_billing_date = (SELECT json_extract(value, '$.d') FROM json_each(?) WHERE json_extract(value, '$.id') = contracts.id)
          WHERE id ${IDS}`,
      ).bind(next, ids),
      syncPlan(db, items.map((i) => i.sento_id)),
    ]);
    return 'paid';
  }
  await db.batch([
    db.prepare(`UPDATE invoices SET status = 'failed', failure_reason = ? WHERE id = ?`).bind(result.reason, invoice.id),
    db.prepare(`UPDATE contracts SET status = 'past_due' WHERE id ${IDS}`).bind(ids),
    syncPlan(db, items.map((i) => i.sento_id)),
    ...items.map((i) => log(db, i.sento_id, `支払いに失敗：${result.reason}`)),
  ]);
  return 'failed';
}

/**
 * 定期実行（10分おき）：解約日が来た契約を終わらせ、請求日が来た契約を請求する。
 * 請求は PAYERS_PER_RUN 件まで。残りは次の実行で続きをする。
 */
export async function runBilling(db: D1Database, provider: PaymentProvider | null, today: string, only?: string) {
  const out = { canceled: 0, paid: 0, failed: 0, skipped: 0, remaining: 0 };
  await db.prepare('UPDATE service_settings SET monthly_price = next_price, next_price = NULL, next_price_from = NULL WHERE next_price IS NOT NULL AND next_price_from <= ?').bind(today).run();
  // 閉店にした銭湯は、次の請求日で解約する
  const closing = await all<{ id: string; sento_id: string }>(db,
    `SELECT c.id, c.sento_id FROM contracts c JOIN sento s ON s.id = c.sento_id WHERE c.status = 'active' AND c.cancel_scheduled_date IS NULL AND s.status = 'closed'`);
  if (closing.length) {
    await db.batch([
      db.prepare(`UPDATE contracts SET cancel_scheduled_date = COALESCE(next_billing_date, ?) WHERE id ${IDS}`).bind(today, JSON.stringify(closing.map((c) => c.id))),
      ...closing.map((c) => log(db, c.sento_id, '閉店のため、解約を予定')),
    ]);
  }
  const toCancel = await all<{ id: string; sento_id: string }>(db,
    `SELECT id, sento_id FROM contracts WHERE status = 'active' AND cancel_scheduled_date IS NOT NULL AND cancel_scheduled_date <= ?`, today);
  if (toCancel.length) {
    await db.batch([
      db.prepare(`UPDATE contracts SET status = 'canceled', canceled_at = cancel_scheduled_date WHERE id ${IDS}`).bind(JSON.stringify(toCancel.map((c) => c.id))),
      syncPlan(db, toCancel.map((c) => c.sento_id)),
      ...toCancel.map((c) => log(db, c.sento_id, '契約が終了')),
    ]);
    out.canceled = toCancel.length;
  }

  const due = await all<Due>(db,
    `SELECT c.id, c.sento_id, ${PAYER_SQL} AS payer, c.next_billing_date, c.billing_day, c.payment_customer_id FROM contracts c JOIN sento s ON s.id = c.sento_id
      WHERE c.status = 'active' AND c.cancel_scheduled_date IS NULL AND c.next_billing_date <= ? ${only ? `AND ${PAYER_SQL} = ?` : ''} ORDER BY payer LIMIT 500`,
    ...(only ? [today, only] : [today]));
  if (!due.length) return out;
  const byPayer = new Map<string, Due[]>();
  for (const d of due) byPayer.set(d.payer, [...(byPayer.get(d.payer) ?? []), d]);
  const payers = [...byPayer];
  out.remaining = Math.max(0, payers.length - PAYERS_PER_RUN);
  const [settings, tiers] = await Promise.all([loadSettings(db), loadTiers(db)]);
  if (!settings) return out;
  for (const [payer, items] of payers.slice(0, PAYERS_PER_RUN)) out[await chargePayer(db, provider, payer, items, settings, tiers)]++;
  return out;
}

/** 支払い方法を変えたあと、失敗した請求をもう一度請求する。成功したら契約が元に戻る */
export async function retryFailed(db: D1Database, provider: PaymentProvider | null, payer: string): Promise<'paid' | 'failed' | 'none'> {
  const items = await all<Due>(db,
    `SELECT c.id, c.sento_id, ${PAYER_SQL} AS payer, c.next_billing_date, c.billing_day, c.payment_customer_id FROM contracts c JOIN sento s ON s.id = c.sento_id
      WHERE c.status = 'past_due' AND ${PAYER_SQL} = ?`, payer);
  if (!items.length) return 'none';
  const [settings, tiers] = await Promise.all([loadSettings(db), loadTiers(db)]);
  if (!settings) return 'none';
  const r = await chargePayer(db, provider, payer, items, settings, tiers);
  return r === 'paid' ? 'paid' : 'failed';
}

// ---- 申し込み・解約 ----

export type PayerStores = { id: string; name: string; group_id: string | null };

/**
 * 申し込み（カード登録のあと）。1つ目の契約の請求日は申し込み日（有料の開始前なら開始日）。
 * グループに契約済みの店舗があれば、請求日をそろえる（それまでの期間は請求しない）。
 */
export async function applyContracts(db: D1Database, provider: PaymentProvider | null, payer: string, sentoIds: string[], customerId: string, today: string) {
  const settings = await loadSettings(db);
  if (!settings) return { error: '料金の設定がありません' };
  const stores = await all<{ id: string }>(db, `SELECT s.id FROM sento s WHERE ${PAYER_SQL} = ? AND s.id ${IDS} AND s.status = 'published'`, payer, JSON.stringify(sentoIds));
  if (stores.length !== sentoIds.length) return { error: '申し込めない店舗が含まれています' };
  const taken = await all(db, `SELECT 1 AS x FROM contracts WHERE status IN ('active','past_due') AND sento_id ${IDS}`, JSON.stringify(sentoIds));
  if (taken.length) return { error: 'すでに契約中の店舗が含まれています' };

  const start = today > settings.paid_start_date ? today : settings.paid_start_date;
  const [anchor] = await all<{ d: string; day: number | null }>(db,
    `SELECT MIN(c.next_billing_date) AS d, MIN(c.billing_day) AS day FROM contracts c JOIN sento s ON s.id = c.sento_id
      WHERE c.status = 'active' AND c.cancel_scheduled_date IS NULL AND ${PAYER_SQL} = ?`, payer);
  const first = anchor?.d && anchor.d > start ? anchor.d : start;
  const rows = sentoIds.map((id) => ({
    id: crypto.randomUUID(), sento_id: id, plan: 'basic', status: 'active', monthly_price: settings.monthly_price, started_at: start,
    next_billing_date: first, billing_day: Number(first.slice(8)), payment_customer_id: customerId,
  }));
  await db.batch([
    insert(db, 'contracts', rows),
    // 同じ支払い主の契約は、カードも同じにする
    db.prepare(`UPDATE contracts SET payment_customer_id = ? WHERE status IN ('active','past_due') AND sento_id IN (SELECT s.id FROM sento s WHERE ${PAYER_SQL} = ?)`).bind(customerId, payer),
    syncPlan(db, sentoIds),
    ...sentoIds.map((id) => log(db, id, '契約を申し込み')),
  ]);
  const billed = first <= today ? await runBilling(db, provider, today, payer) : null;
  return { error: null, billed, firstBillingDate: first };
}

/** 解約：次の請求日で終了する。それまでは全機能を使える */
export async function scheduleCancel(db: D1Database, payer: string, sentoIds: string[], today: string): Promise<number> {
  const rows = await all<{ id: string; sento_id: string; d: string }>(db,
    `SELECT c.id, c.sento_id, COALESCE(c.next_billing_date, ?) AS d FROM contracts c JOIN sento s ON s.id = c.sento_id
      WHERE c.status = 'active' AND c.cancel_scheduled_date IS NULL AND ${PAYER_SQL} = ? AND c.sento_id ${IDS}`, today, payer, JSON.stringify(sentoIds));
  if (!rows.length) return 0;
  await db.batch([
    db.prepare(`UPDATE contracts SET cancel_scheduled_date = COALESCE(next_billing_date, ?) WHERE id ${IDS}`).bind(today, JSON.stringify(rows.map((r) => r.id))),
    ...rows.map((r) => log(db, r.sento_id, `解約を予定（${r.d} に終了）`)),
  ]);
  return rows.length;
}

export async function undoCancel(db: D1Database, payer: string, sentoIds: string[], today: string): Promise<number> {
  const rows = await all<{ id: string; sento_id: string }>(db,
    `SELECT c.id, c.sento_id FROM contracts c JOIN sento s ON s.id = c.sento_id
      WHERE c.status = 'active' AND c.cancel_scheduled_date > ? AND ${PAYER_SQL} = ? AND c.sento_id ${IDS}`, today, payer, JSON.stringify(sentoIds));
  if (!rows.length) return 0;
  await db.batch([
    db.prepare(`UPDATE contracts SET cancel_scheduled_date = NULL WHERE id ${IDS}`).bind(JSON.stringify(rows.map((r) => r.id))),
    ...rows.map((r) => log(db, r.sento_id, '解約の予定を取り消し')),
  ]);
  return rows.length;
}

/** 次回の請求額の見込み。解約予定の店舗は含めない */
export async function nextQuote(db: D1Database, payer: string, tiers: Tier[], price: number) {
  const rows = await all<{ sento_id: string }>(db,
    `SELECT c.sento_id FROM contracts c JOIN sento s ON s.id = c.sento_id WHERE c.status = 'active' AND c.cancel_scheduled_date IS NULL AND ${PAYER_SQL} = ?`, payer);
  return { ...quote(rows.map(() => price), tiers), sentoIds: rows.map((r) => r.sento_id) };
}

// ---- 予告 ----

export type NoticeTarget = { account_id: string; email: string; sento_id: string; name: string };

export const paidNoticeBody = (s: Settings, name: string) =>
  `【銭湯ナビ】${name}の掲載は、${s.paid_start_date}から月額${s.monthly_price}円（税込）の契約の店舗だけが、紹介文・写真・お知らせ・イベントを公開できるようになります。契約しない場合は、店名・住所・電話・営業時間・臨時休業日・料金・設備・地図だけの掲載になります（データは残ります）。自動では請求しません。オーナー画面の「契約・請求」から申し込めます。`;

/** 予告をまだ送っていないオーナー。グループのオーナーは、所属する店舗のうち先頭の1店舗の名前で送る */
export async function pendingNotices(db: D1Database, retryAfter: string, kind: 'paid_start' | 'price_change' = 'paid_start') {
  return all<NoticeTarget>(db,
    `SELECT a.id AS account_id, a.email, s.id AS sento_id, s.name FROM owner_accounts a
       JOIN sento s ON s.id = CASE WHEN a.role = 'owner' THEN a.sento_id ELSE (SELECT MIN(x.id) FROM sento x WHERE x.group_id = a.group_id) END
      WHERE a.is_active = 1 AND a.email IS NOT NULL AND a.role IN ('owner','group_owner') AND s.status = 'published'
        AND NOT EXISTS (SELECT 1 FROM notification_logs n WHERE n.account_id = a.id AND n.kind = ? AND (n.status = 'sent' OR n.sent_at > ?))
        AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.status = 'active' AND (c.sento_id = s.id OR c.sento_id IN (SELECT y.id FROM sento y WHERE y.group_id = a.group_id)))
      ORDER BY a.id LIMIT 200`, kind, retryAfter);
}

/** 予告を送って、送った記録を残す。送れなかったものは failed で残し、次の実行でもう一度試す */
export async function sendNotices(db: D1Database, notifier: Notifier | null, today: string, limit = 10) {
  const out = { sent: 0, failed: 0 };
  const settings = await loadSettings(db);
  if (!notifier || !settings || daysBetween(today, settings.paid_start_date) > NOTICE_DAYS || today >= settings.paid_start_date) return out;
  for (const t of (await pendingNotices(db, new Date(Date.now() - 86_400_000).toISOString().slice(0, 19) + 'Z')).slice(0, limit)) {
    const body = paidNoticeBody(settings, t.name);
    const subject = '【銭湯ナビ】有料の開始のお知らせ';
    const r = await notifier.send(t.email, body, subject);
    await insert(db, 'notification_logs', [{
      id: crypto.randomUUID(), sento_id: t.sento_id, account_id: t.account_id, kind: 'paid_start', status: r.ok ? 'sent' : 'failed', body, sent_at: iso(),
    }]).run();
    out[r.ok ? 'sent' : 'failed']++;
  }
  return out;
}

/** 値上げの予告：契約中のオーナーに、新しい月額と適用開始日を1回だけ送る */
export const priceNoticeBody = (s: Settings, name: string) =>
  `【銭湯ナビ】${name}の月額料金は、${s.next_price_from}の請求から${s.next_price}円（税込）に変わります（現在は${s.monthly_price}円）。解約は、オーナー画面の「契約・請求」からできます。`;

export async function sendPriceNotices(db: D1Database, notifier: Notifier | null, limit = 10) {
  const out = { sent: 0, failed: 0 };
  const settings = await loadSettings(db);
  if (!notifier || !settings?.next_price || !settings.next_price_from || settings.next_price <= settings.monthly_price) return out;
  const retryAfter = new Date(Date.now() - 86_400_000).toISOString().slice(0, 19) + 'Z';
  const targets = await all<NoticeTarget>(db,
    `SELECT a.id AS account_id, a.email, s.id AS sento_id, s.name FROM owner_accounts a
       JOIN sento s ON s.id = CASE WHEN a.role = 'owner' THEN a.sento_id ELSE (SELECT MIN(x.id) FROM sento x WHERE x.group_id = a.group_id) END
      WHERE a.is_active = 1 AND a.email IS NOT NULL AND a.role IN ('owner','group_owner')
        AND EXISTS (SELECT 1 FROM contracts c WHERE c.status IN ('active','past_due') AND (c.sento_id = s.id OR c.sento_id IN (SELECT y.id FROM sento y WHERE y.group_id = a.group_id)))
        AND NOT EXISTS (SELECT 1 FROM notification_logs n WHERE n.account_id = a.id AND n.kind = 'price_change' AND n.body LIKE ? AND (n.status = 'sent' OR n.sent_at > ?))
      ORDER BY a.id LIMIT 200`, `%${settings.next_price_from}の請求から${settings.next_price}円%`, retryAfter);
  for (const t of targets.slice(0, limit)) {
    const body = priceNoticeBody(settings, t.name);
    const subject = '【銭湯ナビ】月額料金の変更のお知らせ';
    const r = await notifier.send(t.email, body, subject);
    await insert(db, 'notification_logs', [{ id: crypto.randomUUID(), sento_id: t.sento_id, account_id: t.account_id, kind: 'price_change', status: r.ok ? 'sent' : 'failed', body, sent_at: iso() }]).run();
    out[r.ok ? 'sent' : 'failed']++;
  }
  return out;
}

export { addDays };
