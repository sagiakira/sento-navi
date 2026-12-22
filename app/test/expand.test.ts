import { describe, expect, it } from 'vitest';
import app from '../src/index';
import { firstFullDay } from '../src/lib/pr';
import { asD1, createSampleDb, emailOf } from './d1';

const ORIGIN = 'http://localhost';

function world() {
  const db = createSampleDb();
  db.exec("INSERT INTO service_settings (id, launch_date, paid_start_date, monthly_price) VALUES (1, '2025-12-01', '2026-12-01', 500)");
  const env = { DB: asD1(db), BUCKET: {} as R2Bucket, DEV_SHOW_CODE: '1', ALLOW_DEBUG_CLOCK: '1' };
  const all = (sql: string) => db.prepare(sql).all().map((r) => ({ ...r })) as Record<string, unknown>[];
  const page = async (path: string) => (await app.request(path, {}, env)).text();
  const admin = (phone = '09000000000') => {
    let cookie = '';
    const send = async (path: string, body?: Record<string, string>) => {
      const res = await app.request(path, {
        method: body ? 'POST' : 'GET', redirect: 'manual',
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
        ...(body ? { body: new URLSearchParams(body).toString() } : {}),
      }, env);
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return { status: res.status, location: decodeURIComponent(res.headers.get('location') ?? ''), html: await res.text() };
    };
    const ready = (async () => {
      const email = emailOf(db, phone);
      const code = /id="dev-code">(\d{6})</.exec((await send('/admin/login', { email })).html)![1]!;
      await send('/admin/verify', { email, code });
    })();
    return { send: async (p: string, b?: Record<string, string>) => (await ready, send(p, b)) };
  };
  return { db, env, all, page, admin };
}

/** 梅の湯は毎日 営業中の時間帯、松の湯は夜だけ。時刻は ?at= で指定 */
const NOON = '?at=2026-12-23T16:30';
const slot = (w: ReturnType<typeof world>, sento: string, start = '2026-12-01', end = '2026-12-31', order = 0) =>
  w.db.prepare(`INSERT INTO pr_slots (id, prefecture_id, sento_id, start_date, end_date, sort_order) VALUES (?, 14, ?, ?, ?, ?)`).run(crypto.randomUUID(), sento, start, end, order);

describe('PR枠', () => {
  it('掲載期間の中だけ、PRバッジ付きで都道府県ページの上部とバナーに出る', async () => {
    const w = world();
    expect(await w.page(`/kanagawa${NOON}`)).not.toContain('pr-badge">PR');
    slot(w, 'umenoyu', '2026-12-20', '2026-12-31');
    const html = await w.page(`/kanagawa${NOON}`);
    expect(html).toContain('class="pr-badge">PR</span>注目の銭湯');
    expect(html).toContain('rel="sponsored"');
    expect(await w.page('/kanagawa?at=2027-01-05T16:30')).not.toContain('注目の銭湯');
    expect(await w.page('/kanagawa?at=2026-12-19T16:30')).not.toContain('注目の銭湯');
  });

  it('モバイルのバナーは、いま営業中の店だけ。営業中がなければバナーを出さず、PC の枠は残る', async () => {
    const w = world();
    slot(w, 'umenoyu', '2026-12-01', '2026-12-31', 0);
    slot(w, 'matsunoyu', '2026-12-01', '2026-12-31', 1);
    const banner = (html: string) => /id="pr-banner"[\s\S]*?<\/aside>/.exec(html)?.[0] ?? '';
    w.db.exec("DELETE FROM temporary_closures");
    const day = await w.page(`/kanagawa${NOON}`);
    const names = [...banner(day).matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(['梅の湯', '松の湯']).toContain(n);

    // 全店が休みの日にバナーは出ない。PC の枠は出る
    w.db.exec(`INSERT INTO temporary_closures (sento_id, date) VALUES ('umenoyu', '2026-12-23'), ('matsunoyu', '2026-12-23')`);
    const closed = await w.page(`/kanagawa${NOON}`);
    expect(banner(closed)).toBe('');
    expect(closed).toContain('注目の銭湯');
    expect(closed).not.toContain("classList.add('has-pr')");
  });

  it('PC は先頭の2店舗まで。並び順で決まる', async () => {
    const w = world();
    slot(w, 'takenoyu', '2026-12-01', '2026-12-31', 2);
    slot(w, 'umenoyu', '2026-12-01', '2026-12-31', 0);
    slot(w, 'matsunoyu', '2026-12-01', '2026-12-31', 1);
    const top = /class="pr-top"[\s\S]*?<\/section>/.exec(await w.page(`/kanagawa${NOON}`))![0];
    expect(top).toContain('梅の湯');
    expect(top).toContain('松の湯');
    expect(top).not.toContain('竹の湯');
  });

  it('同じ日に入れるのは1県3店舗まで。期間の途中で満員になる日も見つける', async () => {
    const w = world();
    const mk = (id: string) => w.db.prepare(`INSERT INTO sento (id, prefecture_id, name, name_kana, municipality, lat, lng, adult_price, status, data_source, last_verified_at) VALUES (?, 14, ?, ?, '横浜市', 35.4, 139.6, 500, 'published', 'x', '2026-12-01')`).run(id, id, id);
    mk('x1');
    const adm = w.admin();
    const add = (sento: string, s: string, e: string) => adm.send('/admin/pr', { sento_id: sento, start_date: s, end_date: e, sort_order: '0' });
    expect((await add('umenoyu', '2027-01-10', '2027-01-20')).location).toContain('追加しました');
    expect((await add('matsunoyu', '2027-01-15', '2027-01-25')).location).toContain('追加しました');
    expect((await add('takenoyu', '2027-01-18', '2027-01-19')).location).toContain('追加しました');
    expect(await firstFullDay(asD1(w.db), 14, '2027-01-01', '2027-01-31')).toBe('2027-01-18');
    expect((await add('x1', '2027-01-01', '2027-01-31')).location).toContain('2027-01-18 は、すでに3店舗');
    expect((await add('x1', '2027-01-21', '2027-01-31')).location).toContain('追加しました');
    expect((await add('umenoyu', '2027-01-12', '2027-01-13')).location).toContain('すでに枠があります');
    expect((await add('umenoyu', '2027-02-02', '2027-02-01')).location).toContain('終了日');
    expect(w.all('SELECT * FROM pr_slots')).toHaveLength(4);
  });

  it('運営スタッフは開けない。公開していない銭湯は枠に入れられない', async () => {
    const w = world();
    const staff = w.admin('09000000001');
    expect((await staff.send('/admin/pr')).status).toBe(403);
    expect((await staff.send('/admin/pr', { sento_id: 'umenoyu', start_date: '2027-01-01', end_date: '2027-01-02' })).status).toBe(403);
    w.db.exec("UPDATE sento SET status = 'closed' WHERE id = 'takenoyu'");
    const adm = w.admin();
    expect((await adm.send('/admin/pr', { sento_id: 'takenoyu', start_date: '2027-01-01', end_date: '2027-01-02' })).location).toContain('公開中の銭湯を選んで');
    expect((await adm.send('/admin/pr')).status).toBe(200);
  });

  it('1年目（有料の開始日より前）は、登録できず、登録済みでも出ない', async () => {
    const w = world();
    w.db.exec("UPDATE service_settings SET paid_start_date = '2027-06-01'");
    const adm = w.admin();
    expect((await adm.send('/admin/pr', { sento_id: 'umenoyu', start_date: '2027-05-31', end_date: '2027-06-30' })).location).toContain('1年目');
    expect((await adm.send('/admin/pr', { sento_id: 'umenoyu', start_date: '2027-06-01', end_date: '2027-06-30' })).location).toContain('追加しました');
    slot(w, 'matsunoyu', '2026-12-01', '2027-12-31');
    expect(await w.page('/kanagawa?at=2026-12-23T16:30')).not.toContain('注目の銭湯');
    expect(await w.page('/kanagawa?at=2027-06-10T16:30')).toContain('注目の銭湯');
    w.db.exec('DELETE FROM service_settings');
    expect(await w.page('/kanagawa?at=2027-06-10T16:30')).not.toContain('注目の銭湯');
  });

  it('閉店した銭湯の枠は出ない', async () => {
    const w = world();
    slot(w, 'umenoyu');
    w.db.exec("UPDATE sento SET status = 'closed' WHERE id = 'umenoyu'");
    expect(await w.page(`/kanagawa${NOON}`)).not.toContain('注目の銭湯');
  });
});

describe('組合との提携', () => {
  it('許諾を記録して提携にすると、銭湯ページに組合名とリンクが出る', async () => {
    const w = world();
    w.db.exec("INSERT INTO unions (id, prefecture_id, name) VALUES ('u1', 14, '神奈川県浴場組合'); UPDATE sento SET union_id = 'u1' WHERE id = 'umenoyu'");
    expect(await w.page('/sento/umenoyu')).not.toContain('神奈川県浴場組合');

    const staff = w.admin('09000000001');
    expect((await staff.send('/admin/unions/u1', { partnership: 'agreed', url: 'https://example.com/', permission_note: '' })).location).toContain('許諾の内容');
    expect((await staff.send('/admin/unions/u1', { partnership: 'agreed', url: 'javascript:alert(1)', permission_note: 'x' })).location).toContain('http://');
    expect((await staff.send('/admin/unions/u1', { partnership: 'agreed', url: 'https://example.com/', permission_note: '2026-12-01 理事長より、メールで許諾' })).location).toContain('保存しました');
    const html = await w.page('/sento/umenoyu');
    expect(html).toContain('所属：');
    expect(html).toContain('<a href="https://example.com/"');
    expect(w.all('SELECT agreed_at FROM unions')[0]!.agreed_at).not.toBeNull();

    await staff.send('/admin/unions/u1', { partnership: 'contacted', url: '', permission_note: '連絡中' });
    expect(await w.page('/sento/umenoyu')).not.toContain('所属：');
    expect(w.all('SELECT agreed_at FROM unions')[0]!.agreed_at).toBeNull();
  });
});

describe('都道府県の追加', () => {
  it('公開中の銭湯がない県は公開できない。公開するとサイトマップと一覧に載る', async () => {
    const w = world();
    const adm = w.admin();
    expect((await adm.send('/admin/master/prefectures', { id: '13', action: 'publish' })).location).toContain('公開できません');
    w.db.prepare(`INSERT INTO sento (id, prefecture_id, name, name_kana, municipality, lat, lng, adult_price, status, data_source, last_verified_at) VALUES ('t1', 13, '東京の湯', 'とうきょうのゆ', '台東区', 35.7, 139.8, 520, 'published', 'x', '2026-12-01')`).run();
    expect((await adm.send('/admin/master/prefectures', { id: '13', action: 'publish' })).status).toBe(303);
    expect(await w.page('/sitemap.xml')).toContain('/tokyo');
    expect(await w.page('/tokyo')).toContain('東京の湯');
    expect(await w.page('/all')).toContain('1軒');
  });
});

describe('イベント管理', () => {
  it('全店舗のイベントを検索して、非公開にできる', async () => {
    const w = world();
    const adm = w.admin('09000000001');
    const html = (await adm.send('/admin/events?q=' + encodeURIComponent('梅の湯'))).html;
    expect(html).toContain('梅の湯');
    expect(html).not.toContain('松の湯');
    const { id } = w.all("SELECT id FROM events WHERE sento_id = 'umenoyu' LIMIT 1")[0]!;
    await adm.send(`/admin/content/umenoyu/events/${id}`, {});
    expect(w.all(`SELECT status FROM events WHERE id = '${id}'`)[0]!.status).toBe('hidden');
    expect((await adm.send('/admin/events?status=hidden')).html).toContain('非公開');
  });
});
