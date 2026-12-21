import { describe, expect, it } from 'vitest';
import { createDb } from './d1';

const count = (db: ReturnType<typeof createDb>, sql: string) => (db.prepare(sql).get() as { n: number }).n;
const addSento = (db: ReturnType<typeof createDb>, id: string, status = 'pending') =>
  db.prepare(`INSERT INTO sento (id, prefecture_id, name, name_kana, municipality, status, data_source, last_verified_at)
              VALUES (?, 14, '梅の湯', 'うめのゆ', '横浜市中区', ?, '現地取材', '2026-12-01')`).run(id, status);

describe('マイグレーション', () => {
  it('33テーブルができる（notification_logs と pr_slots は後の段階で追加）', () => {
    expect(count(createDb(), `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)).toBe(33);
  });

  it('マスタの初期データが入る', () => {
    const db = createDb();
    expect(count(db, 'SELECT COUNT(*) AS n FROM prefectures')).toBe(47);
    expect(count(db, 'SELECT COUNT(*) AS n FROM prefectures WHERE is_published = 1')).toBe(1);
    expect(count(db, `SELECT COUNT(*) AS n FROM holidays WHERE date LIKE '2027-%'`)).toBeGreaterThan(15);
    expect(count(db, 'SELECT COUNT(*) AS n FROM group_discount_tiers')).toBe(3);
  });
});

describe('制約', () => {
  it('位置と料金がない店舗は公開できない', () => {
    const db = createDb();
    addSento(db, 'a');
    expect(() => addSento(db, 'b', 'published')).toThrow(/CHECK/);
  });

  it('owner には店舗が必要', () => {
    expect(() => createDb().exec(`INSERT INTO owner_accounts (id, phone, role) VALUES ('1', '090', 'owner')`)).toThrow(/CHECK/);
  });

  it('有効な契約は1店舗に1件', () => {
    const db = createDb();
    addSento(db, 'a');
    const add = (id: string) => db.exec(`INSERT INTO contracts (id, sento_id, plan, status, monthly_price, started_at) VALUES ('${id}', 'a', 'basic', 'active', 500, '2027-12-01')`);
    add('c1');
    expect(() => add('c2')).toThrow(/UNIQUE/);
  });

  it('終了日が開始日より前のイベントは登録できない', () => {
    const db = createDb();
    addSento(db, 'a');
    expect(() => db.exec(`INSERT INTO events (id, sento_id, title, event_date, event_end_date, category) VALUES ('e', 'a', 'x', '2026-12-10', '2026-12-09', 'season')`)).toThrow(/CHECK/);
  });
});
