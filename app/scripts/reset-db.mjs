// ローカルの開発用 DB を削除する（本番には影響しない）
import { rmSync } from 'node:fs';
rmSync(new URL('../.wrangler/state/v3/d1', import.meta.url), { recursive: true, force: true });
