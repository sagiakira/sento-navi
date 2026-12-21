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
  return { prepare: (sql: string) => ({ all: async () => ({ results: db.prepare(sql).all() }) }) } as unknown as D1Database;
}
