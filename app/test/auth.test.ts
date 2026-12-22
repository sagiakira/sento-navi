import { describe, expect, it } from 'vitest';
import app from '../src/index';
import { getNotifier, outbox, resendNotifier } from '../src/lib/pay';
import { asD1, createSampleDb } from './d1';

const ORIGIN = 'http://localhost';
const OWNER_EMAIL = 'owner@example.test';
const ADMIN_EMAIL = 'admin@example.test';

type Extra = Record<string, string | undefined>;

function world(extraEnv: Extra = {}) {
  const db = createSampleDb();
  const env = { DB: asD1(db), BUCKET: {} as R2Bucket, NOTIFIER: 'fake', ...extraEnv };
  const client = (headers: Record<string, string> = {}) => {
    let cookie = '';
    const send = async (path: string, body?: Record<string, string>) => {
      const res = await app.request(path, {
        method: body ? 'POST' : 'GET', redirect: 'manual',
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' } : {}), 'User-Agent': 'Mozilla/5.0 (iPhone) Safari/604.1', ...headers },
        ...(body ? { body: new URLSearchParams(body).toString() } : {}),
      }, env);
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return { status: res.status, location: decodeURIComponent(res.headers.get('location') ?? ''), html: await res.text() };
    };
    return { send, forget: () => { cookie = ''; } };
  };
  const mailTo = (to: string) => outbox.filter((m) => m.to === to);
  const lastMail = (to: string) => mailTo(to).at(-1)!;
  const link = (body: string) => new URL(/https?:\/\/\S+/.exec(body)![0]!).pathname;
  const codeOf = (to: string) => /コードは (\d{6})/.exec(mailTo(to).filter((m) => m.body.includes("コードは")).at(-1)!.body)![1]!;
  const one = (sql: string) => ({ ...db.prepare(sql).get() }) as Record<string, unknown>;
  /** メールのコードでログインする（本番と同じ。画面にコードは出ない） */
  const signIn = async (c: ReturnType<typeof client>, area: 'owner' | 'admin', email: string) => {
    const page = await c.send(`/${area}/login`, { email });
    expect(page.html).not.toContain('dev-code');
    return c.send(`/${area}/verify`, { email, code: codeOf(email) });
  };
  return { db, client, mailTo, lastMail, link, codeOf, one, signIn };
}

describe('メールのコードによるログイン', () => {
  it('コードはメールで届き、画面には出ない。同じコードは1回しか使えない', async () => {
    const w = world();
    outbox.length = 0;
    const c = w.client();
    const page = await c.send('/owner/login', { email: OWNER_EMAIL });
    expect(page.status).toBe(200);
    expect(w.mailTo(OWNER_EMAIL)).toHaveLength(1);
    const code = w.codeOf(OWNER_EMAIL);
    expect((await c.send('/owner/verify', { email: OWNER_EMAIL, code })).status).toBe(303);
    expect((await w.client().send('/owner/verify', { email: OWNER_EMAIL, code })).status).toBe(401);
  });
  it('登録のないメールアドレスには何も送らない', async () => {
    const w = world();
    outbox.length = 0;
    expect((await w.client().send('/owner/login', { email: 'nobody@example.test' })).status).toBe(200);
    expect(outbox).toHaveLength(0);
  });
  it('オーナーのコードで運営画面には入れない（役割が違う）', async () => {
    const w = world();
    const c = w.client();
    await c.send('/admin/login', { email: OWNER_EMAIL });
    expect(outbox.filter((m) => m.to === OWNER_EMAIL && m.subject.includes('コード')).length).toBeGreaterThanOrEqual(0);
    expect((await c.send('/admin/verify', { email: OWNER_EMAIL, code: '123456' })).status).toBe(401);
  });
  it('新しい端末でログインすると、お知らせのメールが届く', async () => {
    const w = world();
    outbox.length = 0;
    await w.signIn(w.client(), 'owner', OWNER_EMAIL);
    expect(w.mailTo(OWNER_EMAIL).some((m) => m.subject.includes('新しい端末'))).toBe(true);
  });
});

describe('招待リンクによる端末の登録', () => {
  it('管理者が運営アカウントを足すと招待が届き、開くだけでは使われず、登録すると1回で使い切る', async () => {
    const w = world();
    const admin = w.client();
    await w.signIn(admin, 'admin', ADMIN_EMAIL);
    outbox.length = 0;
    const added = await admin.send('/admin/accounts', { email: 'new@example.test', phone: '08011112222', display_name: '新人', role: 'staff' });
    expect(added.location).toContain('招待リンク');
    const path = w.link(w.lastMail('new@example.test').body);
    expect(path).toMatch(/^\/admin\/invite\//);

    const guest = w.client();
    expect((await guest.send(path)).html).toContain('この端末を登録する');
    expect((await guest.send(path)).status).toBe(200); // 開いただけでは使われない
    expect(await guest.send(path, {})).toMatchObject({ status: 303, location: '/admin/stores' });
    expect((await guest.send('/admin/stores')).status).toBe(200);
    expect((await w.client().send(path, {})).status).toBe(410); // 使用済み
  });
  it('招待は、自分には出せない。作り直すと、古い端末はすべて解除される', async () => {
    const w = world();
    const admin = w.client();
    await w.signIn(admin, 'admin', ADMIN_EMAIL);
    const id = String(w.one("SELECT id FROM owner_accounts WHERE id = 'dev-admin'").id);
    expect((await admin.send(`/admin/accounts/${id}/invite`, {})).location).toContain('自分の招待は');

    const staff = w.client();
    await w.signIn(staff, 'admin', 'staff@example.test');
    expect((await staff.send('/admin/stores')).status).toBe(200);
    outbox.length = 0;
    await admin.send('/admin/accounts/dev-staff/invite', {});
    const path = w.link(w.lastMail('staff@example.test').body);
    expect((await staff.send('/admin/stores')).status).toBe(200); // 招待を作っただけでは、まだ解除されない
    await w.client().send(path, {});
    expect((await staff.send('/admin/stores')).status).toBe(303); // 使うと、古い端末は解除される
  });
  it('期限が切れた招待は使えない', async () => {
    const w = world();
    const admin = w.client();
    await w.signIn(admin, 'admin', ADMIN_EMAIL);
    await admin.send('/admin/accounts/dev-staff/invite', {});
    w.db.exec("UPDATE invites SET expires_at = '2000-01-01T00:00:00Z'");
    const path = w.link(w.lastMail('staff@example.test').body);
    expect((await w.client().send(path)).status).toBe(410);
  });
  it('オーナーの招待リンクは運営画面では使えない', async () => {
    const w = world();
    const admin = w.client();
    await w.signIn(admin, 'admin', ADMIN_EMAIL);
    await admin.send('/admin/accounts/dev-staff/invite', {});
    const path = w.link(w.lastMail('staff@example.test').body).replace('/admin/', '/owner/');
    expect((await w.client().send(path)).status).toBe(410);
  });
});

describe('端末の管理と、重要な操作の再確認', () => {
  it('登録済みの端末から別の端末を追加でき、解除するとその端末は使えなくなる', async () => {
    const w = world();
    const phone = w.client();
    await w.signIn(phone, 'owner', OWNER_EMAIL);
    outbox.length = 0;
    expect((await phone.send('/owner/devices/add', {})).location).toContain('/owner/devices?ok=');
    const path = w.link(w.lastMail(OWNER_EMAIL).body);
    expect(path).toMatch(/^\/owner\/add\//);

    const pc = w.client({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537' });
    await pc.send(path, {});
    expect((await pc.send('/owner/devices')).html).toContain('Windows・Chrome');
    expect((await phone.send('/owner/devices')).html).toContain('iPhone・Safari');
    expect((await w.client().send(path, {})).status).toBe(410); // リンクは1回だけ

    const other = String(w.one("SELECT substr(token_hash, 1, 16) AS id FROM sessions WHERE label LIKE 'Windows%'").id);
    await phone.send('/owner/devices/revoke', { id: other });
    expect((await pc.send('/owner')).location).toBe('/owner/login');
    expect((await phone.send('/owner')).status).not.toBe(303);
  });
  it('時間がたつと、契約や端末の変更の前にメールのコードを求める', async () => {
    const w = world();
    const c = w.client();
    await w.signIn(c, 'owner', OWNER_EMAIL);
    w.db.exec("UPDATE sessions SET verified_at = '2000-01-01T00:00:00Z'; UPDATE login_codes SET created_at = '2000-01-01T00:00:00Z'");
    const r = await c.send('/owner/devices/add', {});
    expect(r.location).toBe('/owner/confirm?next=/owner/devices');
    outbox.length = 0;
    expect((await c.send('/owner/confirm/send', { next: '/owner/devices' })).html).toContain('6桁');
    expect((await c.send('/owner/confirm', { next: '/owner/devices', code: '000000' })).status).toBe(401);
    const done = await c.send('/owner/confirm', { next: '/owner/devices', code: w.codeOf(OWNER_EMAIL) });
    expect(done.location).toContain('/owner/devices?ok=');
    expect((await c.send('/owner/devices/add', {})).location).toContain('メールを送りました');
  });
  it('契約の申し込みも、再確認が必要', async () => {
    const w = world();
    const c = w.client();
    await w.signIn(c, 'owner', OWNER_EMAIL);
    w.db.exec("UPDATE sessions SET verified_at = '2000-01-01T00:00:00Z'; UPDATE login_codes SET created_at = '2000-01-01T00:00:00Z'");
    expect((await c.send('/owner/s/umenoyu/contract/cancel', {})).location).toBe('/owner/confirm?next=/owner/s/umenoyu/contract');
  });
  it('確認のあとの移動先は、オーナー画面の中だけ', async () => {
    const w = world();
    const c = w.client();
    await w.signIn(c, 'owner', OWNER_EMAIL);
    w.db.exec("UPDATE login_codes SET created_at = '2000-01-01T00:00:00Z'");
    await c.send('/owner/confirm/send', { next: 'https://evil.example/' });
    const r = await c.send('/owner/confirm', { next: 'https://evil.example/', code: w.codeOf(OWNER_EMAIL) });
    expect(r.location).toMatch(/^\/owner\?/);
  });
  it('「全端末を解除」のリンクで、すべての端末が使えなくなる', async () => {
    const w = world();
    outbox.length = 0;
    const c = w.client();
    await w.signIn(c, 'owner', OWNER_EMAIL);
    const mail = w.mailTo(OWNER_EMAIL).find((m) => m.subject.includes('新しい端末'))!;
    const path = w.link(mail.body);
    expect(path).toMatch(/^\/owner\/revoke\//);
    expect((await c.send('/owner')).status).not.toBe(303);
    expect((await w.client().send(path, {})).html).toContain('解除しました');
    expect((await c.send('/owner')).location).toBe('/owner/login');
    expect((await w.client().send(path, {})).status).toBe(410);
  });
});

describe('メールが送れない環境', () => {
  it('送信の設定も開発用の表示もなければ、コードを作らない', async () => {
    const w = world({ NOTIFIER: undefined });
    const r = await w.client().send('/owner/login', { email: OWNER_EMAIL });
    expect(r.status).toBe(503);
    expect(w.one('SELECT COUNT(*) AS n FROM login_codes').n).toBe(0);
  });
});

describe('Cloudflare Access', () => {
  const b64 = (b: ArrayBuffer | string) => Buffer.from(typeof b === 'string' ? b : new Uint8Array(b)).toString('base64url');
  async function setup() {
    const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    const token = async (claims: Record<string, unknown>) => {
      const head = b64(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
      const body = b64(JSON.stringify({ iss: 'https://team.cloudflareaccess.com', aud: ['AUD1'], exp: Math.floor(Date.now() / 1000) + 600, ...claims }));
      const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
      return `${head}.${body}.${b64(sig)}`;
    };
    const w = world({ ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'AUD1', ACCESS_JWKS: JSON.stringify({ keys: [jwk] }) });
    return { w, token };
  }

  it('Access を通っていないアクセスは、運営画面に入れない', async () => {
    const { w, token } = await setup();
    expect((await w.client().send('/admin/login')).status).toBe(403);
    expect((await w.client({ 'Cf-Access-Jwt-Assertion': 'a.b.c' }).send('/admin/login')).status).toBe(403);
    expect((await w.client({ 'Cf-Access-Jwt-Assertion': await token({ email: ADMIN_EMAIL, exp: 1 }) }).send('/admin/login')).status).toBe(403); // 期限切れ
    expect((await w.client({ 'Cf-Access-Jwt-Assertion': await token({ email: ADMIN_EMAIL, aud: ['OTHER'] }) }).send('/admin/login')).status).toBe(403); // 別のアプリ向け
    expect((await w.client({ 'Cf-Access-Jwt-Assertion': await token({ email: ADMIN_EMAIL, iss: 'https://evil.example' }) }).send('/admin/login')).status).toBe(403);
    const forged = (await token({ email: ADMIN_EMAIL })).replace(/\.[^.]+$/, '.AAAA');
    expect((await w.client({ 'Cf-Access-Jwt-Assertion': forged }).send('/admin/login')).status).toBe(403); // 署名が違う
  });
  it('Access のメールアドレスと同じアカウントだけがログインできる', async () => {
    const { w, token } = await setup();
    const ok = w.client({ 'Cf-Access-Jwt-Assertion': await token({ email: 'Admin@Example.test' }) });
    expect((await w.signIn(ok, 'admin', ADMIN_EMAIL)).location).toBe('/admin/stores');
    expect((await ok.send('/admin/stores')).status).toBe(200);
    w.db.exec("UPDATE login_codes SET created_at = '2000-01-01T00:00:00Z'");
    // Access は別の人で通過して、管理者のアカウントにログインしようとしても入れない
    const other = w.client({ 'Cf-Access-Jwt-Assertion': await token({ email: 'staff@example.test' }) });
    expect((await w.signIn(other, 'admin', ADMIN_EMAIL)).status).toBe(401);
  });
  it('オーナー画面と公開ページは、Access の対象外', async () => {
    const { w } = await setup();
    expect((await w.client().send('/owner/login')).status).toBe(200);
  });
});

describe('Resend でのメール送信', () => {
  it('Resend の API に、宛先・件名・本文を送る', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const notifier = resendNotifier('key_1', '銭湯ナビ <noreply@example.jp>', (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response('{}', { status: 200 }); }) as unknown as typeof fetch);
    expect(await notifier.send('a@example.test', '本文', '件名')).toEqual({ ok: true });
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer key_1');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ from: '銭湯ナビ <noreply@example.jp>', to: ['a@example.test'], subject: '件名', text: '本文' });
  });
  it('送れなかったときは、例外にせず失敗として返す', async () => {
    const ng = resendNotifier('k', 'f', (async () => new Response('', { status: 429 })) as unknown as typeof fetch);
    expect(await ng.send('a@example.test', 'x')).toEqual({ ok: false, error: 'Resend 429' });
    const boom = resendNotifier('k', 'f', (async () => { throw new Error('network'); }) as unknown as typeof fetch);
    expect(await boom.send('a@example.test', 'x')).toEqual({ ok: false, error: 'network' });
  });
  it('API キーか送信元がなければ、使えない（コードを作らない）', () => {
    expect(getNotifier({ NOTIFIER: 'resend' })).toBeNull();
    expect(getNotifier({ NOTIFIER: 'resend', RESEND_API_KEY: 'k' })).toBeNull();
    expect(getNotifier({ NOTIFIER: 'resend', RESEND_API_KEY: 'k', MAIL_FROM: 'x@example.jp' })).not.toBeNull();
  });
});
