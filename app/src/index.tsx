import { Hono, type Context } from 'hono';
import { admin } from './admin/app';
import { claim } from './claim';
import { owner } from './owner/app';
import { LIST_TTL_SECONDS, cached } from './lib/cache';
import { jstClock, weekdayOf, type Clock } from './lib/hours';
import { loadList, loadPrefectures, toCards } from './lib/list';
import { idOfSlug, slugOf } from './lib/prefectures';
import { count, isBot } from './lib/stats';
import { loadSento } from './lib/sento';
import { SentoPage } from './views/SentoPage';
import { PrefPage, TopPage } from './views/search';

type Env = { Bindings: { DB: D1Database; BUCKET: R2Bucket; ALLOW_DEBUG_CLOCK?: string; DEV_SHOW_CODE?: string } };

const app = new Hono<Env>();
const originOf = (c: Context<Env>) => new URL(c.req.url).origin;

/** 日本時間の今。開発時だけ ?at=2026-12-18T18:00 で指定できる */
function clockOf(c: Context<Env>): Clock {
  const at = c.env.ALLOW_DEBUG_CLOCK === '1' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(c.req.query('at') ?? '') : null;
  return at ? { date: at[1]!, minutes: Number(at[2]) * 60 + Number(at[3]) } : jstClock(new Date());
}

const prefectures = (c: Context<Env>) => cached('prefectures', () => loadPrefectures(c.env.DB));

// 運営管理画面（都道府県ページの /:slug より前に置く）
app.route('/admin', admin);
app.route('/owner', owner);
app.route('/claim', claim);

// 写真の配信。DB に行がある写真だけを返す（本人確認の資料はここからは読めない）
app.get('/files/photos/:sid/:id', async (c) => {
  const { sid, id } = c.req.param();
  const found = await c.env.DB.prepare('SELECT 1 AS n FROM photos WHERE id = ? AND sento_id = ?').bind(id, sid).first();
  const file = found ? await c.env.BUCKET.get(`photos/${sid}/${id}`) : null;
  if (!file) return c.text('ページが見つかりません', 404);
  return c.body(await file.arrayBuffer(), 200, {
    'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=3600',
  });
});

// 電話と地図のボタンが押された回数。ほかのサイトからは数えさせない
app.post('/tap/:id/:kind{tel|map}', async (c) => {
  if (c.req.header('Origin') === originOf(c)) {
    await count(c.env.DB, c.req.param('id'), clockOf(c).date, c.req.param('kind') === 'tel' ? 'tel_taps' : 'map_taps');
  }
  return c.body(null, 204);
});

app.get('/', async (c) => c.html(<TopPage prefectures={await prefectures(c)} origin={originOf(c)} locate />));
app.get('/all', async (c) => c.html(<TopPage prefectures={await prefectures(c)} origin={originOf(c)} locate={false} />));

app.get('/robots.txt', (c) => c.text(`User-agent: *\nDisallow: /admin\nDisallow: /owner\nDisallow: /claim\nAllow: /\nSitemap: ${originOf(c)}/sitemap.xml\n`));

app.get('/sitemap.xml', async (c) => {
  const published = (await prefectures(c)).filter((p) => p.is_published);
  const { results } = await c.env.DB.prepare(`SELECT id FROM sento WHERE status = 'published' ORDER BY id`).all<{ id: string }>();
  const paths = ['/all', ...published.map((p) => `/${slugOf(p.id)}`), ...results.map((s) => `/sento/${encodeURIComponent(s.id)}`)];
  const urls = paths.map((p) => `<url><loc>${originOf(c)}${p}</loc></url>`).join('');
  return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, 200, {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': `public, max-age=${LIST_TTL_SECONDS}`,
  });
});

app.get('/sento/:id', async (c) => {
  const clock = clockOf(c);
  const data = await loadSento(c.env.DB, c.req.param('id'), clock.date);
  if (!data) return c.text('ページが見つかりません', 404);
  const asked = c.req.query('month') ?? '';
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? asked : clock.date.slice(0, 7);
  // 月の切り替えと、検索エンジンなどの機械は数えない。数えられなくても表示は続ける
  if (!asked && !isBot(c.req.header('User-Agent'))) await count(c.env.DB, data.sento.id, clock.date, 'page_views').catch(() => {});
  return c.html(<SentoPage data={data} clock={clock} month={month} origin={originOf(c)} />);
});

// 都道府県ページ。ほかのルートより後に置く
app.get('/:slug', async (c) => {
  const id = idOfSlug(c.req.param('slug'));
  const pref = id && (await prefectures(c)).find((p) => p.id === id);
  if (!pref) return c.text('ページが見つかりません', 404);
  const clock = clockOf(c);
  const data = pref.is_published ? await cached(`list/${pref.id}/${clock.date}`, () => loadList(c.env.DB, pref.id, clock.date)) : null;
  const hhmm = `${Math.floor(clock.minutes / 60)}:${String(clock.minutes % 60).padStart(2, '0')}`;
  const [, month, day] = clock.date.split('-').map(Number);
  const dateLabel = `${month}/${day}（${'日月火水木金土'[weekdayOf(clock.date)]}）${hhmm} 現在`;
  return c.html(<PrefPage pref={pref} cards={data ? toCards(data, clock) : []} origin={originOf(c)} dateLabel={dateLabel} />);
});

export default app;
