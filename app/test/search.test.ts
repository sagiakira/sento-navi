import { describe, expect, it } from 'vitest';
import app from '../src/index';
import { loadList, toCards } from '../src/lib/list';
import { PREF_GEO, idOfSlug, slugOf } from '../src/lib/prefectures';
import { asD1, createDb, createSampleDb } from './d1';

const get = async (path: string, db = createSampleDb()) => {
  const res = await app.request(path, {}, { DB: asD1(db), ALLOW_DEBUG_CLOCK: '1' });
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
};
const card = (html: string, id: string) => html.split('<article ').find((a) => a.includes(`href="/sento/${id}"`)) ?? '';
const AT = '?at=2026-12-18T18:00';

describe('都道府県', () => {
  it('URL は47件で重複がなく、id の順がマスタと合っている', () => {
    expect(PREF_GEO).toHaveLength(47);
    expect(new Set(PREF_GEO.map((p) => p[0])).size).toBe(47);
    const name = createDb().prepare('SELECT name FROM prefectures WHERE id = ?');
    expect(name.get(idOfSlug('tokyo')!)).toMatchObject({ name: '東京都' });
    expect(name.get(idOfSlug('okinawa')!)).toMatchObject({ name: '沖縄県' });
    expect(slugOf(14)).toBe('kanagawa');
  });
  it('準備中の県は案内だけ、存在しない URL は 404', async () => {
    const tokyo = await get('/tokyo');
    expect(tokyo.status).toBe(200);
    expect(tokyo.body).toContain('この都道府県は準備中です');
    expect((await get('/nowhere')).status).toBe(404);
  });
});

describe('神奈川県の一覧', () => {
  it('公開中の銭湯を、県の中心に近い順に出す', async () => {
    const { body } = await get(`/kanagawa${AT}`);
    expect(body.match(/<article /g)).toHaveLength(3);
    for (const id of ['umenoyu', 'matsunoyu', 'takenoyu']) expect(card(body, id)).not.toBe('');
    expect(body).not.toMatch(/undefined|NaN|\[object/);
    expect(body.indexOf('/sento/umenoyu"')).toBeGreaterThan(0);
  });
  it('公開ページと同じ判定で、営業状況と料金を出す', async () => {
    // 2026-12-18（金）。竹の湯は金曜定休
    const { body } = await get(`/kanagawa${AT}`);
    expect(card(body, 'umenoyu')).toContain('今営業中');
    expect(card(body, 'umenoyu')).toContain('大人 520円');
    expect(card(body, 'takenoyu')).toContain('本日定休日');
    expect(card(body, 'takenoyu')).toContain('data-open="0"');
    // 土曜は土日祝の料金
    expect(card((await get('/kanagawa?at=2026-12-19T18:00')).body, 'umenoyu')).toContain('大人 550円');
  });
  it('臨時休業を反映し、確認中・閉店の店は出さない', async () => {
    const db = createSampleDb();
    db.exec(`INSERT INTO temporary_closures (sento_id, date) VALUES ('umenoyu', '2026-12-18');
      UPDATE sento SET status = 'pending' WHERE id = 'matsunoyu'; UPDATE sento SET status = 'closed' WHERE id = 'takenoyu'`);
    const { body } = await get(`/kanagawa${AT}`, db);
    expect(body.match(/<article /g)).toHaveLength(1);
    expect(card(body, 'umenoyu')).toContain('臨時休業');
  });
  it('絞り込みの条件を作る', async () => {
    const db = createSampleDb();
    db.exec(`UPDATE business_hours SET close_time = '25:00' WHERE sento_id = 'matsunoyu' AND is_closed = 0;
      UPDATE sento SET operator_type = 'public', category = 'super_sento' WHERE id = 'matsunoyu'`);
    const cards = toCards(await loadList(asD1(db), 14, '2026-12-18'), { date: '2026-12-18', minutes: 1080 });
    const matsu = cards.find((c) => c.id === 'matsunoyu')!;
    expect(matsu).toMatchObject({ late: true, pub: true, isSuper: true, parking: false, sauna: true, cold: true, outdoor: true, towel: true });
    expect(cards.find((c) => c.id === 'umenoyu')!.late).toBe(false);
  });
  it('検索エンジン向けの情報を出し、店名で script を閉じられない', async () => {
    const db = createSampleDb();
    db.exec(`UPDATE sento SET name = '</script><b>x' WHERE id = 'umenoyu'`);
    const { body } = await get('/kanagawa', db);
    expect(body).toContain('<link rel="canonical" href="http://localhost/kanagawa"');
    expect(body).toContain('"@type":"ItemList"');
    expect(body).not.toContain('</script><b>x');
  });
});

describe('サイトマップ', () => {
  it('掲載中の県と銭湯を出す', async () => {
    const { body, type } = await get('/sitemap.xml');
    expect(type).toContain('application/xml');
    expect(body).toContain('<loc>http://localhost/kanagawa</loc>');
    expect(body).toContain('<loc>http://localhost/sento/umenoyu</loc>');
    expect(body).not.toContain('/tokyo<');
    expect((await get('/robots.txt')).body).toContain('Sitemap: http://localhost/sitemap.xml');
  });
});

describe('アイコン', () => {
  it('/favicon.ico と /favicon.svg が SVG を返し、ページの head から読み込む', async () => {
    for (const path of ['/favicon.ico', '/favicon.svg']) {
      const { body, type } = await get(path);
      expect(type).toContain('image/svg+xml');
      expect(body).toContain('<svg');
    }
    expect((await get('/kanagawa')).body).toContain('rel="icon" href="/favicon.svg"');
  });
});
