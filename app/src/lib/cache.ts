// 一覧の読み取りを減らすための短いキャッシュ（Cache API）。
// Node のテストと *.workers.dev では効かず、毎回読み込む（独自ドメインで有効になる）。
export const LIST_TTL_SECONDS = 60;

export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const cache = typeof caches === 'undefined' ? null : (caches as unknown as { default?: Cache }).default;
  if (!cache) return load();
  const url = `https://cache.sento-navi.internal/${key}`;
  const hit = await cache.match(url);
  if (hit) return (await hit.json()) as T;
  const value = await load();
  await cache.put(url, new Response(JSON.stringify(value), { headers: { 'Cache-Control': `max-age=${LIST_TTL_SECONDS}` } }));
  return value;
}
