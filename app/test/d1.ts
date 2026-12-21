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
  return db;
}

export function asD1(db: DatabaseSync): D1Database {
  type Statement = { run: () => Promise<unknown>; runSync: () => void };
  const statement = (sql: string, args: (string | number | null)[]) => ({
    bind: (...next: (string | number | null)[]) => statement(sql, next),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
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
