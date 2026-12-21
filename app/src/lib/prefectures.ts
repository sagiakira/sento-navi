// 都道府県の URL（ローマ字）と、県庁所在地付近の座標。並びは prefectures.id の順（1〜47）
export const PREF_GEO: readonly (readonly [slug: string, lat: number, lng: number])[] = [
  ['hokkaido', 43.06, 141.35], ['aomori', 40.82, 140.74], ['iwate', 39.7, 141.15], ['miyagi', 38.27, 140.87],
  ['akita', 39.72, 140.1], ['yamagata', 38.24, 140.36], ['fukushima', 37.75, 140.47], ['ibaraki', 36.34, 140.45],
  ['tochigi', 36.57, 139.88], ['gunma', 36.39, 139.06], ['saitama', 35.86, 139.65], ['chiba', 35.61, 140.12],
  ['tokyo', 35.69, 139.69], ['kanagawa', 35.45, 139.64], ['niigata', 37.9, 139.02], ['toyama', 36.7, 137.21],
  ['ishikawa', 36.59, 136.63], ['fukui', 36.07, 136.22], ['yamanashi', 35.66, 138.57], ['nagano', 36.65, 138.18],
  ['gifu', 35.39, 136.72], ['shizuoka', 34.98, 138.38], ['aichi', 35.18, 136.91], ['mie', 34.73, 136.51],
  ['shiga', 35.0, 135.87], ['kyoto', 35.02, 135.76], ['osaka', 34.69, 135.52], ['hyogo', 34.69, 135.18],
  ['nara', 34.69, 135.83], ['wakayama', 34.23, 135.17], ['tottori', 35.5, 134.24], ['shimane', 35.47, 133.05],
  ['okayama', 34.66, 133.93], ['hiroshima', 34.4, 132.46], ['yamaguchi', 34.19, 131.47], ['tokushima', 34.07, 134.56],
  ['kagawa', 34.34, 134.04], ['ehime', 33.84, 132.77], ['kochi', 33.56, 133.53], ['fukuoka', 33.61, 130.42],
  ['saga', 33.25, 130.3], ['nagasaki', 32.74, 129.87], ['kumamoto', 32.79, 130.74], ['oita', 33.24, 131.61],
  ['miyazaki', 31.91, 131.42], ['kagoshima', 31.56, 130.56], ['okinawa', 26.21, 127.68],
];

export const slugOf = (id: number): string => PREF_GEO[id - 1]![0];
export const idOfSlug = (slug: string): number | null => {
  const i = PREF_GEO.findIndex((p) => p[0] === slug);
  return i < 0 ? null : i + 1;
};

/** 平面に近似した直線距離（km）。県内の並び替えに使う */
export function distanceKm(a: readonly [number, number], b: readonly [number, number]): number {
  const k = Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot((b[0] - a[0]) * 111, (b[1] - a[1]) * 111 * k);
}
export const formatKm = (km: number): string => (km < 10 ? km.toFixed(1) : String(Math.round(km)));
