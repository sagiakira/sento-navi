import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { IMPORT_HEADERS, parseCsv, toCsv } from '../src/admin/csv';
import app from '../src/index';
import { asD1, createSampleDb, emailOf } from './d1';

const ORIGIN = 'http://localhost';
const ADMIN = '09000000000';
const STAFF = '09000000001';
const ADMIN_EMAIL = 'admin@example.test';

function client(db: DatabaseSync = createSampleDb(), dev = true, d1: D1Database = asD1(db)) {
  const env = { DB: d1, ...(dev ? { DEV_SHOW_CODE: '1', ALLOW_DEBUG_CLOCK: '1' } : {}) };
  let cookie = '';
  const send = async (path: string, body?: Record<string, string | string[]>, origin = ORIGIN) => {
    const data = new URLSearchParams();
    for (const [k, v] of Object.entries(body ?? {})) for (const x of [v].flat()) data.append(k, x);
    const res = await app.request(path, {
      method: body ? 'POST' : 'GET', redirect: 'manual',
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      ...(body ? { body: data.toString() } : {}),
    }, env);
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!;
    return { status: res.status, location: decodeURIComponent(res.headers.get('location') ?? ''), html: await res.text() };
  };
  const signIn = async (phone = ADMIN) => {
    const email = emailOf(db, phone);
    const page = await send('/admin/login', { email });
    const code = /id="dev-code">(\d{6})</.exec(page.html)![1]!;
    return send('/admin/verify', { email, code });
  };
  const one = (sql: string) => ({ ...db.prepare(sql).get() }) as Record<string, unknown>;
  return { db, send, signIn, one };
}

describe('ログイン', () => {
  it('ログインしていなければログイン画面へ移る', async () => {
    const r = await client().send('/admin/stores');
    expect(r).toMatchObject({ status: 303, location: '/admin/login' });
  });
  it('コードが合えば入れて、ログアウトすると無効になる', async () => {
    const c = client();
    expect(await c.signIn()).toMatchObject({ status: 303, location: '/admin/stores' });
    expect((await c.send('/admin/stores')).html).toContain('梅の湯');
    await c.send('/admin/logout', {});
    expect((await c.send('/admin/stores')).status).toBe(303);
  });
  it('登録のないメールアドレスにはコードを作らず、画面の違いを見せない', async () => {
    const c = client();
    const r = await c.send('/admin/login', { email: 'nobody@example.test' });
    expect(r.status).toBe(200);
    expect(r.html).not.toContain('dev-code');
    expect(c.one('SELECT COUNT(*) AS n FROM login_codes').n).toBe(0);
  });
  it('5回間違えたコードは使えず、送り直しは1分に1回まで', async () => {
    const c = client();
    const code = /id="dev-code">(\d{6})</.exec((await c.send('/admin/login', { email: ADMIN_EMAIL })).html)![1]!;
    for (let i = 0; i < 5; i++) expect((await c.send('/admin/verify', { email: ADMIN_EMAIL, code: code === '000000' ? '111111' : '000000' })).status).toBe(401);
    expect((await c.send('/admin/verify', { email: ADMIN_EMAIL, code })).status).toBe(401);
    expect((await c.send('/admin/login', { email: ADMIN_EMAIL })).html).not.toContain('dev-code');
  });
  it('開発の指定がない環境では、コードを画面に出さない', async () => {
    const r = await client(createSampleDb(), false).send('/admin/login', { email: ADMIN_EMAIL });
    expect(r.status).toBe(503);
    expect(r.html).not.toContain('dev-code');
  });
  it('ほかのサイトからの送信は受け付けない', async () => {
    const c = client();
    await c.signIn();
    expect((await c.send('/admin/stores/bulk', { status: 'closed', id: 'umenoyu' }, 'https://example.com')).status).toBe(403);
    expect(c.one("SELECT status FROM sento WHERE id = 'umenoyu'").status).toBe('published');
  });
});

describe('編集と更新情報', () => {
  const price = { 'price.weekday.adult': '530', 'price.weekday.child': '200', 'price.weekday.infant': '80', 'price.holiday.adult': '550', 'price.holiday.child': '220', 'price.holiday.infant': '90',
    'price.season.adult': '600', 'price.season.child': '250', 'price.season.infant': '100', 'price.season.season_name': '冬至ゆず湯・年末年始', 'price.season.season_period': '12/22、12/29〜1/3' };

  it('料金を保存すると公開ページに出て、元に戻せる。お店の確認は変えない', async () => {
    const c = client();
    await c.signIn(STAFF);
    await c.send('/admin/stores/matsunoyu/price', price);
    expect(c.one("SELECT adult_price, owner_confirmed_at FROM sento WHERE id = 'matsunoyu'")).toEqual({ adult_price: 530, owner_confirmed_at: null });
    const log = c.one('SELECT * FROM update_logs');
    expect(log).toMatchObject({ kind: 'price', actor_type: 'staff', needs_review: 0 });
    expect(log.summary).toBe('平日 大人：520 → 530');
    expect((await c.send('/admin/logs')).html).toContain('平日 大人：520 → 530');
    expect((await c.send(`/admin/logs/${log.id}/revert`, {})).location).toContain('元に戻しました');
    expect(c.one("SELECT adult_price FROM sento WHERE id = 'matsunoyu'").adult_price).toBe(520);
  });

  it('後から同じ項目が変わっていたら戻さない', async () => {
    const c = client();
    await c.signIn();
    await c.send('/admin/stores/matsunoyu/price', price);
    const first = c.one('SELECT id FROM update_logs').id;
    await c.send('/admin/stores/matsunoyu/price', { ...price, 'price.weekday.adult': '540' });
    expect((await c.send(`/admin/logs/${first}/revert`, {})).location).toContain('その後に変更されている');
  });

  it('何も変えずに保存すると、どのタブも記録を作らない', async () => {
    const c = client();
    await c.signIn();
    for (const tab of ['basic', 'hours', 'price', 'facility']) {
      const html = (await c.send(`/admin/stores/umenoyu?tab=${tab}`)).html;
      const r = await c.send(`/admin/stores/umenoyu/${tab}`, formValues(html, tab));
      expect(r.location, tab).toContain('変更はありません');
    }
    expect(c.one('SELECT COUNT(*) AS n FROM update_logs').n).toBe(0);
  });

  it('営業時間のまとめ入力を曜日の行に展開し、臨時休業日を登録できる', async () => {
    const c = client();
    await c.signIn();
    await c.send('/admin/stores/umenoyu/hours', { hours_mode: 'grouped', wd_open: '16:00', wd_close: '25:00', we_open: '9:00', we_close: '23:00', closed: ['2'], holiday: 'follow', closed_days: '' });
    const rows = c.db.prepare("SELECT weekday, open_time, is_closed FROM business_hours WHERE sento_id = 'umenoyu' ORDER BY weekday").all();
    expect(rows.map((r) => r.open_time ?? '休')).toEqual(['09:00', '16:00', '休', '16:00', '16:00', '16:00', '09:00']);
    expect(c.one("SELECT closed_days FROM sento WHERE id = 'umenoyu'").closed_days).toBe('火曜日');
    await c.send('/admin/stores/umenoyu/closure', { date: '2026-12-24', action: 'add' });
    expect(c.one('SELECT date FROM temporary_closures').date).toBe('2026-12-24');
  });

  it('料金や位置がない銭湯は公開できない', async () => {
    const c = client();
    await c.signIn();
    c.db.exec(`UPDATE sento SET status = 'pending', lat = NULL, lng = NULL WHERE id = 'takenoyu'`);
    const r = await c.send('/admin/stores/bulk', { status: 'published', id: ['takenoyu'] });
    expect(r.location).toContain('竹の湯');
    expect(c.one("SELECT status FROM sento WHERE id = 'takenoyu'").status).toBe('pending');
  });

  it('設備を保存でき、不正な値は保存しない', async () => {
    const c = client();
    await c.signIn();
    const values = formValues((await c.send('/admin/stores/umenoyu?tab=facility')).html, 'facility');
    const bad = await c.send('/admin/stores/umenoyu/facility', { ...values, 'sauna.male.hot.temperature_c': 'あつい' });
    expect(bad.location).toContain('整数');
    await c.send('/admin/stores/umenoyu/facility', { ...values, 'sauna.male.hot.extra_fee': '0', bath_types: ['4'] });
    expect(c.one("SELECT sauna_extra_fee FROM sento WHERE id = 'umenoyu'").sauna_extra_fee).toBe(0);
    expect(c.db.prepare("SELECT bath_type_id FROM sento_bath_types WHERE sento_id = 'umenoyu'").all()).toEqual([{ bath_type_id: 4 }]);
  });

  it('新規登録した銭湯は、未登録の項目を「未登録」と表示する', async () => {
    const c = client();
    await c.signIn();
    const r = await c.send('/admin/stores/new', { prefecture_id: '14', 'sento.name': '柳湯', 'sento.name_kana': 'やなぎゆ', 'sento.category': 'sento', 'sento.operator_type': 'private',
      'sento.municipality': '横浜市西区', 'sento.lat': '35.45', 'sento.lng': '139.61', 'sento.theme_color': 'beni', 'sento.status': 'pending', 'sento.data_source': '現地取材', 'sento.last_verified_at': '2026-12-21' });
    const id = /\/admin\/stores\/([^?]+)/.exec(r.location)![1]!;
    await c.send(`/admin/stores/${id}/price`, { 'price.weekday.adult': '520' });
    await c.send('/admin/stores/bulk', { status: 'published', id });
    const { html } = await c.send(`/sento/${id}`);
    expect(html).toContain('営業時間未登録');
    expect(html).toContain('サウナの情報はまだ登録されていません');
    expect(html).not.toContain('本日定休日');
  });
});

/** 表示されたフォームの値を、ブラウザが送る形で取り出す */
function formValues(html: string, tab: string): Record<string, string | string[]> {
  const main = html.split(new RegExp(`action="/admin/stores/[^/"]+/${tab}">`))[1]!.split('</form>')[0]!;
  const out: Record<string, string[]> = {};
  const add = (k: string, v: string) => (out[k] ??= []).push(v.replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  for (const [tag] of main.matchAll(/<input[^>]*>/g)) {
    const type = attr(tag, 'type');
    if ((type === 'checkbox' || type === 'radio') && !/\schecked/.test(tag)) continue;
    add(attr(tag, 'name')!, attr(tag, 'value') ?? '');
  }
  for (const [, head, body] of main.matchAll(/<select([^>]*)>(.*?)<\/select>/gs)) {
    const options = [...body!.matchAll(/<option[^>]*>/g)].map(([t]) => t);
    add(attr(head!, 'name')!, attr(options.find((t) => /\sselected/.test(t)) ?? options[0]!, 'value') ?? '');
  }
  for (const [, head, body] of main.matchAll(/<textarea([^>]*)>(.*?)<\/textarea>/gs)) add(attr(head!, 'name')!, body!);
  return out;
}

describe('CSV', () => {
  it('引用符と改行を読み書きでき、式は実行されない形にする', () => {
    const csv = toCsv([['a', 'b'], ['x,"y"\nz', '=1+1']]);
    expect(parseCsv(csv)).toEqual([['a', 'b'], ['x,"y"\nz', "'=1+1"]]);
  });

  const line = (values: Record<string, string>) => IMPORT_HEADERS.map((h) => values[h] ?? '');
  const base = { 都道府県: '神奈川県', 市区町村: '横浜市西区', データソース: '現地取材' };
  const full = { ...base, 店舗名: '柳湯', ふりがな: 'やなぎゆ', 緯度: '35.46', 経度: '139.61', 平日開店: '15:00', 平日閉店: '23:00', 定休日: '月曜日・木曜日', 平日大人: '520', 最寄り駅: '横浜駅', 駅徒歩分: '8' };
  const csv = toCsv([[...IMPORT_HEADERS], line(full), line({ ...base, 店舗名: '梅の湯', ふりがな: 'うめのゆ', 平日大人: '540', 土日祝大人: '560' }), line({ ...base, 店舗名: '', ふりがな: 'x' })]);

  it('重複の候補と不足を示す', async () => {
    const c = client();
    await c.signIn();
    const { html } = await c.send('/admin/import', { csv });
    expect(html).toContain('名前が同じ');
    expect(html).toContain('店舗名は必須です');
  });

  it('新規は登録し、既存は入力のある項目だけ更新する', async () => {
    const c = client();
    await c.signIn();
    const r = await c.send('/admin/import/run', { csv, 'action.2': 'new', 'action.3': 'update:umenoyu', 'action.4': 'new', publish: '1' });
    expect(r.location).toContain('新規 1件、更新 1件');
    const yanagi = c.one("SELECT * FROM sento WHERE name = '柳湯'");
    expect(yanagi).toMatchObject({ status: 'published', adult_price: 520, closed_days: '月曜日・木曜日', category: 'sento' });
    expect(c.db.prepare('SELECT COUNT(*) AS n FROM business_hours WHERE sento_id = ? AND is_closed = 1').get(yanagi.id as string)).toEqual({ n: 2 });
    expect(c.one("SELECT adult_price, address, name FROM sento WHERE id = 'umenoyu'")).toMatchObject({ adult_price: 540, address: '神奈川県横浜市中区日ノ出町3-12-8' });
    // 最終確認日が空欄なら、既存は変えず、新規は今日にする
    expect(c.one("SELECT last_verified_at FROM sento WHERE id = 'umenoyu'").last_verified_at).toBe('2026-12-01');
    expect(yanagi.last_verified_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(c.one("SELECT COUNT(*) AS n FROM update_logs WHERE actor_type = 'import'").n).toBeGreaterThanOrEqual(3);
    expect(c.one("SELECT COUNT(*) AS n FROM business_hours WHERE sento_id = 'umenoyu'").n).toBe(7);
  });

  it('更新が複数あるときは、続きの画面で残りを処理する', async () => {
    const c = client();
    await c.signIn();
    const two = toCsv([[...IMPORT_HEADERS], line({ ...base, 店舗名: '梅の湯', ふりがな: 'うめのゆ', 平日大人: '540' }), line({ ...base, 店舗名: '松の湯', ふりがな: 'まつのゆ', 平日大人: '545' })]);
    const r = await c.send('/admin/import/run', { csv: two, 'action.2': 'update:umenoyu', 'action.3': 'update:matsunoyu' });
    expect(r.html).toContain('残り 1件');
    expect(r.html).toContain('name="action.3"');
    expect(r.html).not.toContain('name="action.2"');
  });

  it('CSV出力は絞り込みに合わせる', async () => {
    const c = client();
    await c.signIn();
    const { html } = await c.send('/admin/stores.csv?confirm=yes');
    expect(html).toContain('梅の湯');
    expect(html).not.toContain('松の湯');
  });
});

describe('権限', () => {
  it('staff はマスタとアカウントを変えられない', async () => {
    const c = client();
    await c.signIn(STAFF);
    expect((await c.send('/admin/master/bath_types', { action: 'add', name: '寝湯' })).status).toBe(403);
    expect((await c.send('/admin/accounts', { phone: '08011112222', role: 'admin' })).status).toBe(403);
    expect((await c.send('/admin/accounts')).status).toBe(403);
  });
  it('admin はマスタを追加でき、使われているものは削除できない', async () => {
    const c = client();
    await c.signIn();
    await c.send('/admin/master/bath_types', { action: 'add', name: '寝湯' });
    expect(c.one("SELECT COUNT(*) AS n FROM bath_types WHERE name = '寝湯'").n).toBe(1);
    expect((await c.send('/admin/master/bath_types', { action: 'delete', id: '1', name: '電気風呂' })).location).toContain('使われている');
  });
  it('無効にしたアカウントは使えない', async () => {
    const c = client();
    await c.signIn(STAFF);
    c.db.exec("UPDATE owner_accounts SET is_active = 0 WHERE id = 'dev-staff'");
    expect((await c.send('/admin/stores')).status).toBe(303);
  });
});

describe('D1 のクエリ数', () => {
  // 無料プランは1回の処理で50まで
  it('重い操作も、1回の送信で50以内に収まる', async () => {
    const db = createSampleDb();
    const d1 = asD1(db);
    let count = 0;
    const prepare = d1.prepare.bind(d1);
    d1.prepare = (sql: string) => (count++, prepare(sql));
    const c = client(db, true, d1);
    await c.signIn();
    const measure = async (path: string, body: Record<string, string | string[]>) => {
      count = 0;
      const r = await c.send(path, body);
      expect(r.status, path).toBeLessThan(400);
      return count;
    };
    const facility = formValues((await c.send('/admin/stores/umenoyu?tab=facility')).html, 'facility');
    expect(await measure('/admin/stores/umenoyu/facility', { ...facility, 'parking.capacity': '20' })).toBeLessThanOrEqual(50);
    const row = (name: string) => IMPORT_HEADERS.map((h) => ({ 店舗名: name, ふりがな: 'あ', 都道府県: '神奈川県', 市区町村: '横浜市中区', データソース: '現地取材', 平日開店: '14:00', 平日閉店: '23:00', 平日大人: '540', 最寄り駅: '関内駅', 駅徒歩分: '3' } as Record<string, string>)[h] ?? '');
    const csv = toCsv([[...IMPORT_HEADERS], row('梅の湯'), ...Array.from({ length: 30 }, (_, i) => row(`新しい湯${i}`))]);
    const actions = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`action.${i + 3}`, 'new']));
    expect(await measure('/admin/import/run', { csv, 'action.2': 'update:umenoyu', ...actions })).toBeLessThanOrEqual(50);
  });
});
