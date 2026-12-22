// Cloudflare Access（運営画面の手前の入口）。Access がつけた署名つきの JWT を確かめて、メールアドレスを取り出す。
// ACCESS_TEAM_DOMAIN（例：xxx.cloudflareaccess.com）と ACCESS_AUD の両方を設定すると、運営画面は Access を通った人だけになる。
export type AccessEnv = { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string; ACCESS_JWKS?: string };

export const accessRequired = (env: AccessEnv) => !!(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);

const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = <T>(s: string) => JSON.parse(new TextDecoder().decode(b64(s))) as T;

let cache: { at: number; keys: JsonWebKey[] } | null = null;
async function keysOf(env: AccessEnv): Promise<JsonWebKey[]> {
  // ACCESS_JWKS は、テストや、公開鍵を直接置きたいときの上書き
  if (env.ACCESS_JWKS) return (JSON.parse(env.ACCESS_JWKS) as { keys: JsonWebKey[] }).keys;
  if (cache && Date.now() - cache.at < 3_600_000) return cache.keys;
  const res = await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
  if (!res.ok) return cache?.keys ?? [];
  cache = { at: Date.now(), keys: ((await res.json()) as { keys: JsonWebKey[] }).keys };
  return cache.keys;
}

/** 署名・有効期限・発行元・対象（aud）を確かめて、メールアドレス（小文字）を返す。通らなければ null */
export async function accessEmail(env: AccessEnv, jwt: string | undefined): Promise<string | null> {
  if (!jwt || !accessRequired(env)) return null;
  const [h, p, s] = jwt.split('.');
  if (!h || !p || !s) return null;
  try {
    const header = json<{ alg: string; kid?: string }>(h);
    if (header.alg !== 'RS256') return null;
    const jwk = (await keysOf(env)).find((k) => (k as { kid?: string }).kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(s), new TextEncoder().encode(`${h}.${p}`)))) return null;
    const claims = json<{ aud?: string | string[]; exp?: number; iss?: string; email?: string }>(p);
    const aud = ([] as string[]).concat(claims.aud ?? []);
    if (!claims.exp || claims.exp * 1000 < Date.now() || claims.iss !== `https://${env.ACCESS_TEAM_DOMAIN}` || !aud.includes(env.ACCESS_AUD!)) return null;
    return claims.email ? claims.email.toLowerCase() : null;
  } catch {
    return null;
  }
}
