import { describe, expect, it } from 'vitest';
import {
  addMonths, applyContracts, daysBetween, discountFor, loadTiers, quote, retryFailed, runBilling, scheduleCancel, sendNotices, sendPriceNotices, undoCancel,
} from '../src/lib/billing';
import { fakeNotifier, fakeProvider, type Notifier } from '../src/lib/pay';
import app from '../src/index';
import { asD1, createSampleDb, emailOf } from './d1';

const ORIGIN = 'http://localhost';
const OWNER = '09011110000';
const ADMIN = '09000000000';
const STAFF = '09000000001';
const PAID = '2027-12-01'; // 有料の開始日
const TIERS = [{ min_stores: 10, discount_percent: 20 }, { min_stores: 5, discount_percent: 15 }, { min_stores: 2, discount_percent: 10 }];

function world() {
  const db = createSampleDb();
  const d1 = asD1(db);
  let queries = 0;
  const prepare = d1.prepare.bind(d1);
  d1.prepare = (sql: string) => (queries++, prepare(sql));
  db.exec("DELETE FROM owner_accounts WHERE id = 'dev-owner'");
  db.exec(`INSERT INTO service_settings (id, launch_date, paid_start_date, monthly_price) VALUES (1, '2026-12-01', '${PAID}', 500)`);
  const env = { DB: d1, BUCKET: {} as R2Bucket, DEV_SHOW_CODE: '1', ALLOW_DEBUG_CLOCK: '1', PAYMENT_PROVIDER: 'fake', NOTIFIER: 'fake' };
  const all = (sql: string) => db.prepare(sql).all().map((r) => ({ ...r })) as Record<string, unknown>[];
  const one = (sql: string) => all(sql)[0]!;
  const client = () => {
    let cookie = '';
    const send = async (path: string, body?: Record<string, string | string[]>) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(body ?? {})) for (const x of [v].flat()) p.append(k, x);
      const res = await app.request(path, {
        method: body ? 'POST' : 'GET', redirect: 'manual',
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
        ...(body ? { body: p.toString() } : {}),
      }, env);
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return { status: res.status, location: decodeURIComponent(res.headers.get('location') ?? ''), html: await res.text() };
    };
    const signIn = async (phone: string, area: 'owner' | 'admin') => {
      const email = emailOf(db, phone);
      const code = /id="dev-code">(\d{6})</.exec((await send(`/${area}/login`, { email })).html)![1]!;
      return send(`/${area}/verify`, { email, code });
    };
    return { send, signIn };
  };
  const ids = ['umenoyu', 'matsunoyu', 'takenoyu'];
  return { db, d1, env, all, one, client, ids, queries: () => queries, reset: () => (queries = 0) };
}

/** オーナーが、カード登録の画面を通って申し込む。ok=支払いに成功するカード */
async function applyViaScreens(w: ReturnType<typeof world>, c: ReturnType<ReturnType<typeof world>['client']>, base: string, at: string, sentoIds: string[], card: 'ok' | 'ng' = 'ok') {
  const start = await c.send(`${base}/contract/apply?at=${at}`, { sento: sentoIds });
  expect(start.location, start.html).toContain('/pay/fake/card');
  const page = new URL(start.location, ORIGIN);
  const ref = page.searchParams.get('ref')!;
  const ret = `${page.searchParams.get('return')}?ref=${ref}&customer=fake_${card}_${crypto.randomUUID()}&at=${at}`;
  return c.send(new URL(ret).pathname + new URL(ret).search);
}

describe('料金の計算', () => {
  it('グループ割引は店舗数で決まり、1円未満は切り捨てる', () => {
    expect([1, 2, 4, 5, 9, 10, 20].map((n) => discountFor(TIERS, n))).toEqual([0, 10, 10, 15, 15, 20, 20]);
    expect(quote([500], TIERS)).toEqual({ storeCount: 1, subtotal: 500, discount: 0, total: 500 });
    expect(quote([500, 500, 500], TIERS)).toMatchObject({ discount: 10, total: 1350 });
    expect(quote([333, 333], TIERS).total).toBe(599);
    expect(quote([], TIERS).total).toBe(0);
  });
  it('月の足し算は、請求日が月末を超える月は末日にする', () => {
    expect(addMonths('2027-01-31', 1, 31)).toBe('2027-02-28');
    expect(addMonths('2027-02-28', 1, 31)).toBe('2027-03-31');
    expect(addMonths('2027-12-15', 1)).toBe('2028-01-15');
    expect(addMonths('2028-01-31', 1, 31)).toBe('2028-02-29');
    expect(daysBetween('2027-11-01', '2027-12-01')).toBe(30);
  });
});

describe('契約と請求（日付を進める）', () => {
  it('申し込み → 有料の開始日に請求 → 毎月請求', async () => {
    const w = world();
    const owner = w.client();
    w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES ('o1', ?, 'owner', 'umenoyu')`).run(OWNER);
    await owner.signIn(OWNER, 'owner');
    const base = '/owner/s/umenoyu';

    // 申し込みの受付前
    expect((await owner.send(`${base}/contract/apply?at=2027-09-01T12:00`, { sento: ['umenoyu'] })).location).toContain('まだ申し込みを受け付けていません');

    const done = await applyViaScreens(w, owner, base, '2027-10-15T12:00', ['umenoyu']);
    expect(done.location).toContain('最初の請求日は 2027-12-01');
    expect(w.one('SELECT status, next_billing_date, started_at FROM contracts')).toEqual({ status: 'active', next_billing_date: PAID, started_at: PAID });
    expect(w.one("SELECT hp_plan_status FROM sento WHERE id = 'umenoyu'").hp_plan_status).toBe('contracted');
    expect(w.all('SELECT * FROM invoices')).toHaveLength(0);

    // 開始日の前は請求しない。開始日に1回だけ請求する（同じ日に何度実行しても1回）
    expect(await runBilling(w.d1, fakeProvider, '2027-11-30')).toMatchObject({ paid: 0 });
    expect(await runBilling(w.d1, fakeProvider, PAID)).toMatchObject({ paid: 1 });
    expect(await runBilling(w.d1, fakeProvider, PAID)).toMatchObject({ paid: 0 });
    expect(w.all('SELECT billing_month, total, status FROM invoices')).toEqual([{ billing_month: '2027-12', total: 500, status: 'paid' }]);
    expect(w.one('SELECT next_billing_date FROM contracts').next_billing_date).toBe('2028-01-01');

    await runBilling(w.d1, fakeProvider, '2028-01-01');
    await runBilling(w.d1, fakeProvider, '2028-02-01');
    expect(w.all('SELECT billing_month FROM invoices ORDER BY billing_month').map((r) => r.billing_month)).toEqual(['2027-12', '2028-01', '2028-02']);

    // 請求書は自分の分だけ開ける
    const { id } = w.one('SELECT id FROM invoices LIMIT 1');
    expect((await owner.send(`${base}/contract/invoices/${id}`)).html).toContain('500円');
    const other = w.client();
    w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES ('o2', '09022220000', 'owner', 'matsunoyu')`).run();
    await other.signIn('09022220000', 'owner');
    expect((await other.send(`/owner/s/matsunoyu/contract/invoices/${id}`)).status).toBe(404);
    expect((await other.send(`/owner/s/umenoyu/contract`)).status).toBe(404);
  });

  it('未契約の店舗は、有料の開始日から基本の掲載だけになる。契約すると元に戻る', async () => {
    const w = world();
    const page = async (at: string) => (await app.request(`/sento/umenoyu?at=${at}T12:00`, {}, w.env)).text();
    expect(await page('2027-11-30')).toContain('お知らせ');
    expect(await page(PAID)).not.toContain('id="photos"');
    const r = await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ok_00000000', PAID);
    expect(r.error).toBeNull();
    expect(await page(PAID)).toContain('id="photos"');
  });

  it('支払いに失敗すると基本の掲載だけになり、カードを変えると戻る', async () => {
    const w = world();
    const r = await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ng_00000000', PAID);
    expect(r.billed).toMatchObject({ failed: 1 });
    expect(w.one('SELECT status FROM contracts').status).toBe('past_due');
    expect(w.one('SELECT status, failure_reason FROM invoices')).toMatchObject({ status: 'failed' });
    expect(w.one("SELECT hp_plan_status FROM sento WHERE id = 'umenoyu'").hp_plan_status).toBe('none');
    expect((await (await app.request(`/sento/umenoyu?at=${PAID}T12:00`, {}, w.env)).text())).not.toContain('id="photos"');
    expect(await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ok_00000000', PAID)).toMatchObject({ error: 'すでに契約中の店舗が含まれています' });

    // 失敗中は定期実行で請求しない。カードを変えると、同じ請求を請求し直す
    expect(await runBilling(w.d1, fakeProvider, '2027-12-05')).toMatchObject({ paid: 0, failed: 0 });
    w.db.exec("UPDATE contracts SET payment_customer_id = 'fake_ok_00000000'");
    expect(await retryFailed(w.d1, fakeProvider, 'umenoyu')).toBe('paid');
    expect(w.all('SELECT status FROM invoices')).toEqual([{ status: 'paid' }]);
    expect(w.one('SELECT status, next_billing_date FROM contracts')).toEqual({ status: 'active', next_billing_date: '2028-01-01' });
  });

  it('グループは1通にまとめて請求し、割引する。後から加えた店舗は請求日をそろえる', async () => {
    const w = world();
    w.db.exec("INSERT INTO owner_groups (id, name) VALUES ('g', 'テスト'); UPDATE sento SET group_id = 'g'");
    expect((await applyContracts(w.d1, fakeProvider, 'g', ['umenoyu', 'matsunoyu'], 'fake_ok_00000000', '2027-11-20')).error).toBeNull();
    await runBilling(w.d1, fakeProvider, PAID);
    expect(w.all('SELECT group_id, store_count, discount_percent, subtotal, total FROM invoices')).toEqual([{ group_id: 'g', store_count: 2, discount_percent: 10, subtotal: 1000, total: 900 }]);
    expect(w.all('SELECT amount FROM invoice_items').map((r) => r.amount)).toEqual([450, 450]);

    // 12/20 に3店舗目を申し込む。最初の請求は次の請求日（1/1）。それまでは請求しない
    const r = await applyContracts(w.d1, fakeProvider, 'g', ['takenoyu'], 'fake_ok_00000000', '2027-12-20');
    expect(r).toMatchObject({ error: null, firstBillingDate: '2028-01-01', billed: null });
    await runBilling(w.d1, fakeProvider, '2028-01-01');
    expect(w.one("SELECT store_count, discount_percent, total FROM invoices WHERE billing_month = '2028-01'")).toEqual({ store_count: 3, discount_percent: 10, total: 1350 });
  });

  it('解約は次の請求日で終わり、それまでは使える。予定は取り消せて、請求額と割引の店舗数に入らない', async () => {
    const w = world();
    w.db.exec("INSERT INTO owner_groups (id, name) VALUES ('g', 'テスト'); UPDATE sento SET group_id = 'g'");
    await applyContracts(w.d1, fakeProvider, 'g', w.ids, 'fake_ok_00000000', '2027-11-20');
    await runBilling(w.d1, fakeProvider, PAID);
    expect(w.one("SELECT total FROM invoices WHERE billing_month = '2027-12'").total).toBe(1350);

    expect(await scheduleCancel(w.d1, 'g', ['takenoyu'], '2027-12-10')).toBe(1);
    expect(w.one("SELECT cancel_scheduled_date FROM contracts WHERE sento_id = 'takenoyu'").cancel_scheduled_date).toBe('2028-01-01');
    // 終了の日までは契約中で、全機能が使える
    expect(w.one("SELECT hp_plan_status FROM sento WHERE id = 'takenoyu'").hp_plan_status).toBe('contracted');
    expect(await undoCancel(w.d1, 'g', ['takenoyu'], '2027-12-10')).toBe(1);
    await scheduleCancel(w.d1, 'g', ['takenoyu'], '2027-12-11');

    expect(await runBilling(w.d1, fakeProvider, '2028-01-01')).toMatchObject({ canceled: 1, paid: 1 });
    expect(w.one("SELECT status FROM contracts WHERE sento_id = 'takenoyu'").status).toBe('canceled');
    expect(w.one("SELECT hp_plan_status FROM sento WHERE id = 'takenoyu'").hp_plan_status).toBe('none');
    // 2店舗に減ったので、10%引きの 900円
    expect(w.one("SELECT store_count, discount_percent, total FROM invoices WHERE billing_month = '2028-01'")).toEqual({ store_count: 2, discount_percent: 10, total: 900 });
    // 終わった契約は、日付を進めても請求しない
    await runBilling(w.d1, fakeProvider, '2028-02-01');
    expect(w.one("SELECT store_count FROM invoices WHERE billing_month = '2028-02'").store_count).toBe(2);
  });

  it('料金設定を変えると、次の請求から新しい月額になる', async () => {
    const w = world();
    await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ok_00000000', '2027-11-20');
    await runBilling(w.d1, fakeProvider, PAID);
    w.db.exec('UPDATE service_settings SET monthly_price = 600');
    await runBilling(w.d1, fakeProvider, '2028-01-01');
    expect(w.all('SELECT billing_month, total FROM invoices ORDER BY billing_month')).toEqual([{ billing_month: '2027-12', total: 500 }, { billing_month: '2028-01', total: 600 }]);
  });

  it('決済が未設定なら請求を保留し、設定されたあとの実行で請求する', async () => {
    const w = world();
    await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ok_00000000', '2027-11-20');
    expect(await runBilling(w.d1, null, PAID)).toMatchObject({ skipped: 1, paid: 0 });
    expect(w.one('SELECT status FROM contracts').status).toBe('active');
    expect(await runBilling(w.d1, fakeProvider, PAID)).toMatchObject({ paid: 1 });
    expect(w.all('SELECT * FROM invoices')).toHaveLength(1);
  });

  it('他の支払い主の店舗は申し込めず、別の店舗の契約を解約できない', async () => {
    const w = world();
    expect(await applyContracts(w.d1, fakeProvider, 'umenoyu', ['matsunoyu'], 'fake_ok_00000000', PAID)).toMatchObject({ error: '申し込めない店舗が含まれています' });
    await applyContracts(w.d1, fakeProvider, 'matsunoyu', ['matsunoyu'], 'fake_ok_00000000', PAID);
    expect(await scheduleCancel(w.d1, 'umenoyu', ['matsunoyu'], PAID)).toBe(0);
  });

  it('1回の実行で請求する支払い主は5件まで。残りは次の実行で続け、クエリは50以内', async () => {
    const w = world();
    for (let i = 0; i < 12; i++) {
      w.db.prepare(`INSERT INTO sento (id, prefecture_id, name, name_kana, municipality, lat, lng, adult_price, status, data_source, last_verified_at) VALUES (?, 14, ?, ?, '横浜市', 35.4, 139.6, 500, 'published', 'x', '2027-01-01')`).run(`s${i}`, `店${i}`, `てん${i}`);
      await applyContracts(w.d1, fakeProvider, `s${i}`, [`s${i}`], 'fake_ok_00000000', '2027-11-20');
    }
    w.reset();
    const first = await runBilling(w.d1, fakeProvider, PAID);
    expect(first).toMatchObject({ paid: 5, remaining: 7 });
    expect(w.queries()).toBeLessThanOrEqual(50);
    expect(await runBilling(w.d1, fakeProvider, PAID)).toMatchObject({ paid: 5, remaining: 2 });
    expect(await runBilling(w.d1, fakeProvider, PAID)).toMatchObject({ paid: 2, remaining: 0 });
    expect(w.all('SELECT * FROM invoices')).toHaveLength(12);
  });
});

describe('料金の予告', () => {
  const owner = (w: ReturnType<typeof world>) => w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES ('o1', ?, 'owner', 'umenoyu')`).run(OWNER);

  it('開始の45日前から1回だけ送り、送った記録を残す。契約済みには送らない', async () => {
    const w = world();
    owner(w);
    w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES ('o2', '09022220000', 'owner', 'matsunoyu')`).run();
    await applyContracts(w.d1, fakeProvider, 'matsunoyu', ['matsunoyu'], 'fake_ok_00000000', '2027-10-01');
    expect(await sendNotices(w.d1, fakeNotifier, '2027-10-10')).toEqual({ sent: 0, failed: 0 });
    expect(await sendNotices(w.d1, fakeNotifier, '2027-10-20')).toEqual({ sent: 1, failed: 0 });
    expect(await sendNotices(w.d1, fakeNotifier, '2027-10-21')).toEqual({ sent: 0, failed: 0 });
    expect(w.all('SELECT sento_id, kind, status FROM notification_logs')).toEqual([{ sento_id: 'umenoyu', kind: 'paid_start', status: 'sent' }]);
    expect(String(w.one('SELECT body FROM notification_logs').body)).toContain('紹介文・写真・お知らせ・イベント');
    expect(await sendNotices(w.d1, fakeNotifier, PAID)).toEqual({ sent: 0, failed: 0 });
  });

  it('送れなかったものは失敗として残し、1日たつまでは送り直さない', async () => {
    const w = world();
    owner(w);
    const broken: Notifier = { send: async () => ({ ok: false, error: 'x' }) };
    expect(await sendNotices(w.d1, broken, '2027-10-20')).toEqual({ sent: 0, failed: 1 });
    expect(await sendNotices(w.d1, broken, '2027-10-20')).toEqual({ sent: 0, failed: 0 });
    expect(await sendNotices(w.d1, null, '2027-10-20')).toEqual({ sent: 0, failed: 0 });
    w.db.exec("UPDATE notification_logs SET sent_at = '2020-01-01T00:00:00Z'");
    expect(await sendNotices(w.d1, fakeNotifier, '2027-10-21')).toEqual({ sent: 1, failed: 0 });
  });
});

describe('運営画面と公開ページ', () => {
  it('契約・請求・料金設定は管理者だけが開ける', async () => {
    const w = world();
    const staff = w.client();
    await staff.signIn(STAFF, 'admin');
    for (const p of ['/admin/contracts', '/admin/pricing', '/admin/groups', '/admin/billing-notices']) expect((await staff.send(p)).status, p).toBe(403);
    expect((await staff.send('/admin/pricing', { launch_date: '2027-01-01', paid_start_date: '2028-01-01', monthly_price: '1' })).status).toBe(403);
    const admin = w.client();
    await admin.signIn(ADMIN, 'admin');
    for (const p of ['/admin/contracts', '/admin/pricing', '/admin/groups', '/admin/billing-notices']) expect((await admin.send(p)).status, p).toBe(200);
  });

  it('料金設定を保存でき、不正な値は断る', async () => {
    const w = world();
    const admin = w.client();
    await admin.signIn(ADMIN, 'admin');
    const ok = { launch_date: '2026-12-01', paid_start_date: '2027-12-01', monthly_price: '450', 'min.0': '2', 'pct.0': '12', 'min.1': '6', 'pct.1': '18' };
    expect((await admin.send('/admin/pricing', ok)).location).toContain('保存しました');
    expect(w.one('SELECT monthly_price FROM service_settings').monthly_price).toBe(450);
    expect(w.all('SELECT * FROM group_discount_tiers ORDER BY min_stores')).toEqual([{ min_stores: 2, discount_percent: 12 }, { min_stores: 6, discount_percent: 18 }]);
    expect((await loadTiers(w.d1)).length).toBe(2);
    expect((await admin.send('/admin/pricing', { ...ok, paid_start_date: '2026-11-01' })).location).toContain('より後の日付');
    expect((await admin.send('/admin/pricing', { ...ok, 'pct.0': '101' })).location).toContain('0〜100');
    expect((await admin.send('/admin/pricing', { ...ok, 'min.1': '2' })).location).toContain('同じ店舗数');
    expect(w.one('SELECT monthly_price FROM service_settings').monthly_price).toBe(450);
    expect(String(w.one('SELECT summary FROM settings_logs').summary)).toContain('月額：500円 → 450円');
  });

  it('契約中の店舗は、グループから外せない', async () => {
    const w = world();
    const admin = w.client();
    await admin.signIn(ADMIN, 'admin');
    w.db.exec("INSERT INTO owner_groups (id, name) VALUES ('g', 'テスト'); UPDATE sento SET group_id = 'g' WHERE id = 'umenoyu'");
    await applyContracts(w.d1, fakeProvider, 'g', ['umenoyu'], 'fake_ok_00000000', PAID);
    expect((await admin.send('/admin/groups/g/remove/umenoyu', {})).location).toContain('契約を終えてから');
    expect((await admin.send('/admin/groups/g/add', { sento_id: 'matsunoyu' })).location).toContain('追加しました');
  });

  it('特定商取引法の表記は誰でも読め、未記入の項目は「準備中」と出る', async () => {
    const w = world();
    const html = await (await app.request('/legal/tokushoho', {}, w.env)).text();
    expect(html).toContain('月額500円');
    expect(html).toContain('準備中');
  });

  it('開発用でない環境では、開発用のカード登録の画面を開けない', async () => {
    const w = world();
    expect((await app.request('/pay/fake/card?ref=x&return=/x', {}, { ...w.env, PAYMENT_PROVIDER: undefined })).status).toBe(404);
    expect((await app.request('/pay/fake/card?ref=x&return=https://evil.example/x', {}, w.env)).status).toBe(400);
  });

  it('カード登録の戻りは、一度しか使えない', async () => {
    const w = world();
    w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES ('o1', ?, 'owner', 'umenoyu')`).run(OWNER);
    const c = w.client();
    await c.signIn(OWNER, 'owner');
    const start = await c.send('/owner/s/umenoyu/contract/apply?at=2027-10-15T12:00', { sento: ['umenoyu'] });
    const ref = new URL(start.location, ORIGIN).searchParams.get('ref')!;
    const back = `/owner/s/umenoyu/contract/return?ref=${ref}&customer=fake_ok_${crypto.randomUUID()}&at=2027-10-15T12:00`;
    expect((await c.send(back)).location).toContain('申し込みました');
    expect((await c.send(back)).location).toContain('やり直してください');
    expect(w.all('SELECT * FROM contracts')).toHaveLength(1);
    // 偽の顧客 ID は受け付けない
    const again = await c.send('/owner/s/umenoyu/contract/card', {});
    const ref2 = new URL(again.location, ORIGIN).searchParams.get('ref')!;
    expect((await c.send(`/owner/s/umenoyu/contract/return?ref=${ref2}&customer=cus_hacked`)).location).toContain('登録できませんでした');
  });
});

describe('閉店と値上げ', () => {
  it('閉店にした銭湯は、次の請求日で解約になり、請求しない', async () => {
    const w = world();
    await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ok_00000000', '2027-11-20');
    await runBilling(w.d1, fakeProvider, PAID);
    w.db.exec("UPDATE sento SET status = 'closed' WHERE id = 'umenoyu'");
    await runBilling(w.d1, fakeProvider, '2027-12-10');
    expect(w.one('SELECT cancel_scheduled_date FROM contracts').cancel_scheduled_date).toBe('2028-01-01');
    expect(await runBilling(w.d1, fakeProvider, '2028-01-01')).toMatchObject({ canceled: 1, paid: 0 });
    expect(w.all('SELECT billing_month FROM invoices')).toEqual([{ billing_month: '2027-12' }]);
  });

  it('値上げは予約した日の請求から。値下げはすぐ。予約は31日以上先でないと入れられない', async () => {
    const w = world();
    const admin = w.client();
    await admin.signIn(ADMIN, 'admin');
    const base = { launch_date: '2026-12-01', paid_start_date: PAID, 'min.0': '2', 'pct.0': '10' };
    expect((await admin.send('/admin/pricing', { ...base, monthly_price: '600', next_price: '', next_price_from: '' })).location).toContain('予約してください');
    expect((await admin.send('/admin/pricing', { ...base, monthly_price: '500', next_price: '600', next_price_from: '' })).location).toContain('両方');
    expect((await admin.send('/admin/pricing', { ...base, monthly_price: '500', next_price: '600', next_price_from: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10) })).location).toContain('31日以上先');

    expect((await admin.send('/admin/pricing', { ...base, monthly_price: '500', next_price: '600', next_price_from: '2999-02-01' })).location).toContain('値上げの予告は');
    expect(w.one('SELECT next_price, next_price_from FROM service_settings')).toEqual({ next_price: 600, next_price_from: '2999-02-01' });
    // 適用日が来るまで 500円。その日の請求から 600円
    w.db.exec("UPDATE service_settings SET next_price_from = '2028-02-01'");
    await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ok_00000000', '2027-11-20');
    await runBilling(w.d1, fakeProvider, PAID);
    await runBilling(w.d1, fakeProvider, '2028-01-01');
    await runBilling(w.d1, fakeProvider, '2028-02-01');
    expect(w.all('SELECT billing_month, total FROM invoices ORDER BY billing_month')).toEqual([
      { billing_month: '2027-12', total: 500 }, { billing_month: '2028-01', total: 500 }, { billing_month: '2028-02', total: 600 },
    ]);
    expect(w.one('SELECT monthly_price, next_price FROM service_settings')).toEqual({ monthly_price: 600, next_price: null });
  });

  it('値上げの予告は、契約中のオーナーに1回だけ送り、記録する', async () => {
    const w = world();
    w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES ('o1', '09011110000', 'owner', 'umenoyu')`).run();
    w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES ('o2', '09022220000', 'owner', 'matsunoyu')`).run();
    await applyContracts(w.d1, fakeProvider, 'umenoyu', ['umenoyu'], 'fake_ok_00000000', '2027-11-20');
    w.db.exec("UPDATE service_settings SET next_price = 600, next_price_from = '2028-03-01'");
    expect(await sendPriceNotices(w.d1, fakeNotifier)).toEqual({ sent: 1, failed: 0 });
    expect(await sendPriceNotices(w.d1, fakeNotifier)).toEqual({ sent: 0, failed: 0 });
    expect(w.all("SELECT sento_id, kind FROM notification_logs")).toEqual([{ sento_id: 'umenoyu', kind: 'price_change' }]);
    expect(String(w.one('SELECT body FROM notification_logs').body)).toContain('2028-03-01の請求から600円');
    // 値下げの予約は、知らせない
    w.db.exec("UPDATE service_settings SET next_price = 400");
    expect(await sendPriceNotices(w.d1, fakeNotifier)).toEqual({ sent: 0, failed: 0 });
  });
});
