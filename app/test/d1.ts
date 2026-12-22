// テスト用：マイグレーションを適用したメモリ上の SQLite と、D1 の最小限の代わり
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export function createDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  // テスト用：メールアドレスなしで作ったアカウントには、電話番号から決めたメールアドレスを付ける
  db.exec("CREATE TRIGGER test_default_email AFTER INSERT ON owner_accounts WHEN NEW.email IS NULL BEGIN UPDATE owner_accounts SET email = NEW.phone || '@example.test' WHERE id = NEW.id; END");
  return db;
}

/** テスト用：電話番号から、そのアカウントのメールアドレスを引く（なければ存在しないアドレス） */
export const emailOf = (db: DatabaseSync, phone: string) => (db.prepare('SELECT email FROM owner_accounts WHERE phone = ?').get(phone) as { email: string } | undefined)?.email ?? `${phone}@nobody.test`;

export function asD1(db: DatabaseSync): D1Database {
  type Statement = { run: () => Promise<unknown>; runSync: () => void };
  const statement = (sql: string, args: (string | number | null)[]) => ({
    bind: (...next: (string | number | null)[]) => statement(sql, next),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => { const r = db.prepare(sql).run(...args); return { ...r, meta: { changes: Number(r.changes) } }; },
    runSync: () => void db.prepare(sql).run(...args),
  });
  const batch = async (statements: Statement[]) => {
    db.exec('BEGIN');
    try {
      for (const s of statements) s.runSync();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return { prepare: (sql: string) => statement(sql, []), batch } as unknown as D1Database;
}

export function createSampleDb(): DatabaseSync {
  const db = createDb();
  db.exec(readFileSync(new URL('../seed/sample.sql', import.meta.url), 'utf8'));
  return db;
}
