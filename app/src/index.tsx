import { Hono } from 'hono';
import type { FC } from 'hono/jsx';

type Env = { Bindings: { DB: D1Database } };
type Prefecture = { id: number; name: string; is_published: number; sento_count: number };

const app = new Hono<Env>();

const Page: FC<{ prefectures: Prefecture[] }> = ({ prefectures }) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>銭湯ナビ（仮）</title>
      <style>{`body{font-family:sans-serif;margin:24px;background:#F8F2E6;color:#221F1A}
ul{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;padding:0;list-style:none}
li{background:#fff;border:1px solid #E1D5B8;border-radius:8px;padding:8px 12px}
small{display:block;color:#5B5648}`}</style>
    </head>
    <body>
      <h1>全国の都道府県から、銭湯を探す。</h1>
      <p>開発中の画面です。</p>
      <ul>
        {prefectures.map((p) => (
          <li>
            {p.name}
            <small>{p.is_published ? `${p.sento_count}軒` : '準備中'}</small>
          </li>
        ))}
      </ul>
    </body>
  </html>
);

app.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.name, p.is_published, COUNT(s.id) AS sento_count
       FROM prefectures p
       LEFT JOIN sento s ON s.prefecture_id = p.id AND s.status = 'published'
      GROUP BY p.id
      ORDER BY p.id`,
  ).all<Prefecture>();
  return c.html(<Page prefectures={results} />);
});

export default app;
