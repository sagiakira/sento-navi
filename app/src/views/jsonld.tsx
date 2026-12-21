import type { FC } from 'hono/jsx';
import { raw } from 'hono/html';

/** 構造化データ。`<` を置き換えて、入力値が script タグを閉じられないようにする */
export const JsonLd: FC<{ data: unknown }> = ({ data }) => (
  <script type="application/ld+json">{raw(JSON.stringify(data).replace(/</g, '\\u003c'))}</script>
);
