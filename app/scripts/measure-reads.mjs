// 一覧の1回の表示で D1 が読む行数を、ローカルの D1（miniflare）で測る：node scripts/measure-reads.mjs [軒数]
// 見本の梅の湯を指定の軒数まで複製して、一時的な DB で実行する（開発用の DB は変えない）
import { readFileSync, readdirSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';

const stores = Number(process.argv[2] ?? 600);
const dir = mkdtempSync(join(tmpdir(), 'sento-reads-'));
const proxy = await getPlatformProxy({ persist: { path: dir } });
const db = proxy.env.DB;

// コメントを除いて1文ずつ実行する
const run = async (sql) => {
  const statements = sql.replace(/^\s*--.*$/gm, '').split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < statements.length; i += 100) await db.batch(statements.slice(i, i + 100).map((s) => db.prepare(s)));
};
const root = new URL('..', import.meta.url);
for (const f of readdirSync(new URL('migrations/', root)).sort()) await run(readFileSync(new URL(`migrations/${f}`, root), 'utf8'));
const sample = readFileSync(new URL('seed/sample.sql', root), 'utf8');
await run(sample);
const ume = sample.split('\n').filter((l) => l.includes("'umenoyu'") && !/INTO (photos|notices|events) /.test(l));
for (let i = 3; i < stores; i++) await run(ume.join('\n').replaceAll("'umenoyu'", `'copy${i}'`));

// src/lib/list.ts の SQL を通して、読み取り行数を足し上げる
let total = 0;
const counting = {
  prepare: (sql) => ({
    bind: (...args) => ({
      all: async () => {
        const r = await db.prepare(sql).bind(...args).all();
        total += r.meta.rows_read ?? NaN;
        console.log(String(r.meta.rows_read).padStart(7), sql.replace(/\s+/g, ' ').slice(0, 60));
        return r;
      },
    }),
  }),
};
const { loadList } = await import('../src/lib/list.ts');
await loadList(counting, 14, '2026-12-18');
console.log(`${stores}軒の一覧 1回分：${total} 行（無料枠 1日500万行 → キャッシュなしで約 ${Math.floor(5_000_000 / total)} 回）`);
await proxy.dispose();
rmSync(dir, { recursive: true, force: true });
