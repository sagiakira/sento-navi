import { describe, expect, it } from 'vitest';
import app from '../src/index';
import { asD1, createSampleDb } from './d1';

const get = async (path: string, db = createSampleDb(), debug = true) => {
  const res = await app.request(path, {}, { DB: asD1(db), ...(debug ? { ALLOW_DEBUG_CLOCK: '1' } : {}) });
  return { status: res.status, html: await res.text() };
};
const AT = '?at=2026-12-18T18:00';
const UNCHECKED = 'お店の確認前の情報です';

describe('公開ページ', () => {
  it.each(['umenoyu', 'matsunoyu', 'takenoyu'])('見本の %s が表示できる', async (id) => {
    const r = await get(`/sento/${id}${AT}`);
    expect(r.status).toBe(200);
    expect(r.html).not.toMatch(/undefined|NaN|\[object/);
  });

  it('状態・料金・お知らせ・イベントが出る', async () => {
    const { html } = await get(`/sento/umenoyu${AT}`);
    expect(html).toContain('本日営業中');
    expect(html).toContain('15:00〜24:00');
    expect(html).toContain('520円');
    expect(html).toContain('露天風呂を改修しました');
    expect(html).toContain('冬至の柚子湯');
    expect(html).not.toContain(UNCHECKED);
  });

  it('未確認の店は「確認前」と表示する', async () => {
    expect((await get(`/sento/matsunoyu${AT}`)).html).toContain(UNCHECKED);
  });

  it('2年目以降の未契約の店は、基本の掲載だけにする', async () => {
    const db = createSampleDb();
    db.exec(`INSERT INTO service_settings (id, launch_date, paid_start_date) VALUES (1, '2025-12-01', '2026-12-01')`);
    const { html } = await get(`/sento/umenoyu${AT}`, db);
    expect(html).toContain(UNCHECKED);
    expect(html).toContain('520円');
    expect(html).not.toContain('露天風呂を改修しました');
    expect(html).not.toContain('冬至の柚子湯');
    expect(html).not.toContain('日ノ出町の住宅街');
  });

  it('臨時休業日は「臨時休業」と表示し、重なるイベントにも付ける', async () => {
    const db = createSampleDb();
    db.exec(`INSERT INTO temporary_closures (sento_id, date) VALUES ('umenoyu', '2026-12-22')`);
    const { html } = await get('/sento/umenoyu?at=2026-12-22T18:00', db);
    expect(html).toContain('>臨時休業</span>');
    expect(html).toContain('【臨時休業】冬至の柚子湯');
  });

  it('確認中の店は出さず、閉店した店は閉店と表示する', async () => {
    const db = createSampleDb();
    db.exec(`UPDATE sento SET status = 'pending' WHERE id = 'matsunoyu'; UPDATE sento SET status = 'closed' WHERE id = 'takenoyu'`);
    expect((await get('/sento/matsunoyu', db)).status).toBe(404);
    expect((await get('/sento/takenoyu', db)).html).toContain('この銭湯は閉店しました');
  });

  it('入力された文字はエスケープする', async () => {
    const db = createSampleDb();
    db.exec(`UPDATE sento SET description = '<script>alert(1)</script>' WHERE id = 'umenoyu'`);
    expect((await get(`/sento/umenoyu${AT}`, db)).html).not.toContain('<script>alert');
  });

  it('デバッグ指定がない環境では日時を指定できない', async () => {
    const { html } = await get('/sento/umenoyu?at=2020-01-01T00:00', createSampleDb(), false);
    expect(html).not.toContain('1/1（水）');
  });
});
