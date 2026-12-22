import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import app from '../src/index';
import { asD1, createSampleDb, emailOf } from './d1';

const ORIGIN = 'http://localhost';
const OWNER = '09011110000';
const ADMIN = '09000000000';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const AT = '?at=2026-12-21T18:00';

function memoryBucket() {
  const files = new Map<string, { data: ArrayBuffer; type: string }>();
  const bucket = {
    put: async (key: string, data: ArrayBuffer, o: { httpMetadata: { contentType: string } }) => void files.set(key, { data, type: o.httpMetadata.contentType }),
    get: async (key: string) => {
      const f = files.get(key);
      return f ? { arrayBuffer: async () => f.data, httpMetadata: { contentType: f.type } } : null;
    },
    delete: async (key: string) => void files.delete(key),
  } as unknown as R2Bucket;
  return { bucket, files };
}

function world(wrap: (d: D1Database) => D1Database = (d) => d) {
  const db: DatabaseSync = createSampleDb();
  const { bucket, files } = memoryBucket();
  const env = { DB: wrap(asD1(db)), BUCKET: bucket, DEV_SHOW_CODE: '1', ALLOW_DEBUG_CLOCK: '1' };
  const all = (sql: string) => db.prepare(sql).all().map((r) => ({ ...r })) as Record<string, unknown>[];
  const one = (sql: string) => all(sql)[0]!;
  const [ume, matsu, take] = ['梅の湯', '松の湯', '竹の湯'].map((n) => String(one(`SELECT id FROM sento WHERE name = '${n}'`).id));

  const client = () => {
    let cookie = '';
    const send = async (path: string, body?: Record<string, string | string[]> | FormData, headers: Record<string, string> = {}) => {
      let payload: string | FormData | undefined;
      if (body instanceof FormData) payload = body;
      else if (body) {
        const p = new URLSearchParams();
        for (const [k, v] of Object.entries(body)) for (const x of [v].flat()) p.append(k, x);
        payload = p.toString();
      }
      const res = await app.request(path, {
        method: body ? 'POST' : 'GET', redirect: 'manual',
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body ? { Origin: ORIGIN } : {}),
          ...(typeof payload === 'string' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          ...headers,
        },
        ...(payload !== undefined ? { body: payload } : {}),
      }, env);
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return { status: res.status, location: decodeURIComponent(res.headers.get('location') ?? ''), html: await res.text() };
    };
    const signIn = async (phone: string, area: 'owner' | 'admin' = 'owner') => {
      const email = emailOf(db, phone);
      const page = await send(`/${area}/login`, { email });
      const code = /id="dev-code">(\d{6})</.exec(page.html)![1]!;
      return send(`/${area}/verify`, { email, code });
    };
    return { send, signIn };
  };

  const addOwner = (phone: string, sento: string) =>
    db.prepare(`INSERT INTO owner_accounts (id, phone, role, sento_id) VALUES (?, ?, 'owner', ?)`).run(`acc-${phone}`, phone, sento);

  const apply = async (sento: string, phone: string, data: Uint8Array<ArrayBuffer> = PNG) => {
    const f = new FormData();
    f.set('name', '申請 太郎');
    f.set('phone', phone);
    f.set('email', `${phone}@example.test`);
    f.set('role', '店長');
    f.set('file', new File([data], 'a.png', { type: 'image/png' }));
    return client().send(`/claim/${sento}`, f);
  };

  return { db, files, all, one, client, addOwner, apply, ume: ume!, matsu: matsu!, take: take! };
}

async function ownerOfUme() {
  const w = world();
  w.addOwner(OWNER, w.ume);
  const c = w.client();
  await c.signIn(OWNER);
  return { ...w, c, base: `/owner/s/${w.ume}` };
}

const decode = (s: string) =>
  s.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

/** 画面のフォームを、そのまま送るときの値にする */
function asForm(html: string): Record<string, string | string[]> {
  const out: Record<string, string[]> = {};
  const add = (name: string, value: string) => void (out[name] ??= []).push(decode(value));
  const form = /<form method="post" data-unsaved[\s\S]*?<\/form>/.exec(html)![0];
  const attr = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];
  for (const [tag] of form.matchAll(/<input[^>]*>/g)) {
    const type = attr(tag, 'type');
    if ((type === 'checkbox' || type === 'radio') && !/ checked/.test(tag)) continue;
    add(attr(tag, 'name')!, attr(tag, 'value') ?? (type === 'checkbox' ? 'on' : ''));
  }
  for (const [, tag, body] of form.matchAll(/<select([^>]*)>([\s\S]*?)<\/select>/g)) {
    const option = /<option value="([^"]*)" selected/.exec(body!) ?? /<option value="([^"]*)"/.exec(body!);
    add(attr(tag!, 'name')!, option![1]!);
  }
  for (const [, tag, body] of form.matchAll(/<textarea([^>]*)>([\s\S]*?)<\/textarea>/g)) add(attr(tag!, 'name')!, body!);
  return out;
}

describe('オーナー申請', () => {
  it('申請して承認されると、ログインできる', async () => {
    const w = world();
    expect((await w.apply(w.ume, OWNER)).status).toBe(200);
    const claim = w.one('SELECT * FROM owner_claims');
    expect(claim).toMatchObject({ status: 'pending', applicant_phone: OWNER });
    expect(w.files.has(String(claim.evidence_url))).toBe(true);

    const before = w.client();
    expect((await before.send('/owner/login', { email: `${OWNER}@example.test` })).html).not.toContain('dev-code');

    const staff = w.client();
    await staff.signIn(ADMIN, 'admin');
    expect((await staff.send('/admin/claims')).html).toContain('申請 太郎');
    expect((await staff.send(`/admin/claims/${claim.id}/evidence`)).status).toBe(200);
    await staff.send(`/admin/claims/${claim.id}/approve`, {});
    expect(w.one('SELECT status FROM owner_claims').status).toBe('approved');

    const o = w.client();
    expect(await o.signIn(OWNER)).toMatchObject({ status: 303, location: '/owner' });
    expect((await o.send('/owner')).location).toBe(`/owner/s/${w.ume}`);
  });

  it('本人確認の資料は、運営にログインしないと読めない', async () => {
    const w = world();
    await w.apply(w.ume, OWNER);
    const { id } = w.one('SELECT id FROM owner_claims');
    expect((await w.client().send(`/admin/claims/${id}/evidence`)).status).toBe(303);
    expect((await w.client().send(`/files/claims/${id}`)).status).toBe(404);
  });

  it('画像・PDF でないファイルと、多すぎる申請は受け付けない', async () => {
    const w = world();
    expect((await w.apply(w.ume, OWNER, new TextEncoder().encode('<svg onload=alert(1)>'))).status).toBe(400);
    for (let i = 0; i < 3; i++) expect((await w.apply(w.ume, OWNER)).status).toBe(200);
    expect((await w.apply(w.matsu, OWNER)).status).toBe(400);
  });

  it('別の店のオーナーを承認すると、グループになって店舗を切り替えられる', async () => {
    const w = world();
    w.addOwner(OWNER, w.ume);
    await w.apply(w.matsu, OWNER);
    const staff = w.client();
    await staff.signIn(ADMIN, 'admin');
    await staff.send(`/admin/claims/${w.one('SELECT id FROM owner_claims').id}/approve`, {});
    expect(w.one(`SELECT role FROM owner_accounts WHERE phone = '${OWNER}'`).role).toBe('group_owner');

    const o = w.client();
    await o.signIn(OWNER);
    const home = (await o.send(`/owner/s/${w.matsu}${AT}`)).html;
    expect(home).toContain('梅の湯');
    expect(home).toContain('他の店舗の対応・不足');
    expect((await o.send(`/owner/s/${w.take}`)).status).toBe(404);
  });
});

describe('他店のデータ', () => {
  it('他店の画面は開けず、送信もできない', async () => {
    const w = await ownerOfUme();
    for (const page of ['', '/basic', '/facility', '/notices', '/events', '/photos']) {
      expect((await w.c.send(`/owner/s/${w.matsu}${page}`)).status, page).toBe(404);
    }
    const snapshot = () => JSON.stringify([w.all('SELECT * FROM sento'), w.all('SELECT * FROM temporary_closures'), w.all('SELECT * FROM notices'), w.all('SELECT * FROM events')]);
    const before = snapshot();
    for (const path of ['/confirm', '/closure', '/basic', '/facility', '/notices', '/events']) {
      const r = await w.c.send(`/owner/s/${w.matsu}${path}`, { action: 'add', date: '2027-01-05', title: 'x', event_date: '2027-01-05', category: 'sauna' });
      expect(r.status, path).toBe(404);
    }
    expect(snapshot()).toBe(before);
  });

  it('自分の店の URL に他店の行の ID を入れても、変更できない', async () => {
    const w = await ownerOfUme();
    w.db.prepare(`INSERT INTO notices (id, sento_id, title) VALUES ('other-n', ?, '松の知らせ')`).run(w.matsu);
    w.db.prepare(`INSERT INTO events (id, sento_id, title, event_date, category) VALUES ('other-e', ?, '松の催し', '2027-01-05', 'sauna')`).run(w.matsu);
    w.db.prepare(`INSERT INTO photos (id, sento_id, url) VALUES ('other-p', ?, '/x')`).run(w.matsu);
    for (const [path, body] of [
      ['/notices/other-n', { title: '書き換え' }],
      ['/notices/other-n/delete', {}],
      ['/events/other-e', { title: '書き換え', event_date: '2027-01-05', category: 'sauna' }],
      ['/events/other-e/cancel', {}],
      ['/events/other-e/delete', {}],
      ['/photos/other-p/delete', {}],
    ] as const) {
      expect((await w.c.send(w.base + path, body)).status, path).toBe(404);
    }
    expect(w.one(`SELECT title FROM notices WHERE id = 'other-n'`).title).toBe('松の知らせ');
    expect(w.one(`SELECT title, status FROM events WHERE id = 'other-e'`)).toMatchObject({ title: '松の催し', status: 'published' });
    expect(w.one(`SELECT COUNT(*) AS n FROM photos WHERE id = 'other-p'`).n).toBe(1);
  });

  it('ログインしていない、別のサイトからの送信、運営のセッションは使えない', async () => {
    const w = await ownerOfUme();
    expect((await w.client().send(w.base)).location).toBe('/owner/login');
    expect((await w.c.send(`${w.base}/confirm`, {}, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await w.c.send('/admin/stores')).location).toBe('/admin/login');
    const staff = w.client();
    await staff.signIn(ADMIN, 'admin');
    expect((await staff.send(w.base)).location).toBe('/owner/login');
  });
});

describe('ログインの保持と送信の制限', () => {
  it('オーナーは最後の利用から90日。コードは1分に1回、1日5回まで', async () => {
    const w = await ownerOfUme();
    const days = () => (Date.parse(String(w.one(`SELECT expires_at FROM sessions`).expires_at)) - Date.now()) / 86_400_000;
    expect(days()).toBeGreaterThan(89.9);
    w.db.exec(`UPDATE sessions SET expires_at = '${new Date(Date.now() + 86_400_000).toISOString().slice(0, 19)}Z'`);
    await w.c.send(w.base);
    expect(days()).toBeGreaterThan(89.9);

    const codes = () => Number(w.one('SELECT COUNT(*) AS n FROM login_codes').n);
    const again = () => w.client().send('/owner/login', { email: `${OWNER}@example.test` });
    await again();
    expect(codes()).toBe(1);
    for (let i = 0; i < 6; i++) {
      w.db.exec(`UPDATE login_codes SET created_at = '${new Date(Date.now() - 120_000).toISOString().slice(0, 19)}Z'`);
      await again();
    }
    expect(codes()).toBe(5);
  });
});

describe('ダッシュボードと編集', () => {
  it('臨時休業日を登録すると公開ページに出て、取り消すと記録も残らない', async () => {
    const w = await ownerOfUme();
    const logs = () => w.one('SELECT COUNT(*) AS n FROM update_logs').n;
    const before = logs();
    await w.c.send(`${w.base}/closure`, { action: 'add', date: '2026-12-21' });
    expect((await w.c.send(w.base + AT)).html).toContain('class="status">臨時休業');
    expect((await w.client().send(`/sento/${w.ume}${AT}`)).html).toContain('臨時休業');
    expect(logs()).toBe(Number(before) + 1);
    await w.c.send(`${w.base}/closure`, { action: 'remove', date: '2026-12-21' });
    expect(logs()).toBe(before);
  });

  it('「内容に間違いはありません」で確認済みになる', async () => {
    const w = await ownerOfUme();
    w.db.prepare('UPDATE sento SET owner_confirmed_at = NULL WHERE id = ?').run(w.ume);
    expect((await w.c.send(w.base)).html).toContain('初期の情報をご確認ください');
    await w.c.send(`${w.base}/confirm`, {});
    expect(w.one(`SELECT owner_confirmed_at FROM sento WHERE id = '${w.ume}'`).owner_confirmed_at).not.toBeNull();
  });

  it('基本情報の保存は、変えた項目だけを記録し、名前の変更は要確認になる', async () => {
    const w = await ownerOfUme();
    const form = asForm((await w.c.send(`${w.base}/basic`)).html);
    const unchanged = await w.c.send(`${w.base}/basic`, form);
    expect(unchanged.location).toContain('変更はありません');
    await w.c.send(`${w.base}/basic`, { ...form, 'sento.name': '新梅の湯' });
    expect(w.one(`SELECT name FROM sento WHERE id = '${w.ume}'`).name).toBe('新梅の湯');
    expect(w.one('SELECT * FROM update_logs ORDER BY rowid DESC LIMIT 1')).toMatchObject({ actor_type: 'owner', needs_review: 1, kind: 'basic' });
  });

  it('入力中に運営が同じ項目を変えていたら、どちらを残すか選ぶ', async () => {
    const w = await ownerOfUme();
    const form = { ...asForm((await w.c.send(`${w.base}/basic`)).html), 'sento.phone': '045-000-1111', 'sento.description': '自分の紹介文' };
    w.db.prepare(`UPDATE sento SET phone = '045-999-9999' WHERE id = ?`).run(w.ume);
    expect((await w.c.send(`${w.base}/basic`, form)).html).toContain('運営が同じ項目を変更しました');
    await w.c.send(`${w.base}/basic`, { ...form, resolve: 'theirs' });
    expect(w.one(`SELECT phone, description FROM sento WHERE id = '${w.ume}'`)).toMatchObject({ phone: '045-999-9999', description: '自分の紹介文' });
  });
});

describe('お知らせ・イベント・写真', () => {
  it('投稿が公開ページに出て、運営が非公開にすると消える', async () => {
    const w = await ownerOfUme();
    await w.c.send(`${w.base}/notices`, { title: '年末年始の営業', body: '' });
    await w.c.send(`${w.base}/events`, { title: '朝風呂の会', event_date: '2026-12-27', category: 'special' });
    const page = () => w.client().send(`/sento/${w.ume}${AT}`);
    expect((await page()).html).toContain('年末年始の営業');
    expect((await page()).html).toContain('朝風呂の会');

    const staff = w.client();
    await staff.signIn(ADMIN, 'admin');
    const { id } = w.one(`SELECT id FROM notices WHERE title = '年末年始の営業'`);
    await staff.send(`/admin/content/${w.ume}/notices/${id}`, {});
    expect((await page()).html).not.toContain('年末年始の営業');
    expect((await w.c.send(`${w.base}/notices`)).html).toContain('運営により非公開');
  });

  it('写真は8枚まで。画像でないものは断り、削除すると配信されない', async () => {
    const w = await ownerOfUme();
    w.db.prepare('DELETE FROM photos WHERE sento_id = ?').run(w.ume);
    const upload = (data: Uint8Array<ArrayBuffer>) => {
      const f = new FormData();
      f.set('file', new File([data], 'p.png', { type: 'image/png' }));
      return w.c.send(`${w.base}/photos`, f);
    };
    expect((await upload(new TextEncoder().encode('<html>'))).location).toContain('error=');
    for (let i = 0; i < 8; i++) expect((await upload(PNG)).location).toContain('ok=');
    expect((await upload(PNG)).location).toContain('8枚まで');

    const { id, url } = w.one('SELECT id, url FROM photos ORDER BY sort_order LIMIT 1');
    expect((await w.client().send(String(url))).status).toBe(200);
    await w.c.send(`${w.base}/photos/${id}/down`, {});
    expect(w.one(`SELECT sort_order FROM photos WHERE id = '${id}'`).sort_order).toBe(1);
    await w.c.send(`${w.base}/photos/${id}/delete`, {});
    expect((await w.client().send(String(url))).status).toBe(404);
    expect(w.files.size).toBe(7);
  });

  it('2年目以降の未契約の店舗は投稿できない', async () => {
    const w = await ownerOfUme();
    w.db.exec(`DELETE FROM contracts; INSERT OR REPLACE INTO service_settings (id, launch_date, paid_start_date) VALUES (1, '1999-01-01', '2000-01-01')`);
    const before = w.one('SELECT COUNT(*) AS n FROM notices').n;
    expect((await w.c.send(`${w.base}/notices`, { title: 'x' })).location).toContain('契約していない');
    expect(w.one('SELECT COUNT(*) AS n FROM notices').n).toBe(before);
    expect((await w.c.send(w.base)).html).toContain('未契約です');
  });
});

describe('利用者の反応', () => {
  it('閲覧・電話・地図を日ごとに数える。機械と別サイトからは数えない', async () => {
    const w = world();
    const visitor = w.client();
    const stats = () => w.all(`SELECT page_views, tel_taps, map_taps FROM page_daily_stats WHERE sento_id = '${w.ume}' AND date = '2026-12-21'`)[0];
    w.db.exec('DELETE FROM page_daily_stats');
    await visitor.send(`/sento/${w.ume}${AT}`, undefined, { 'User-Agent': 'Mozilla/5.0' });
    await visitor.send(`/sento/${w.ume}${AT}`, undefined, { 'User-Agent': 'Googlebot' });
    await visitor.send(`/tap/${w.ume}/tel${AT}`, {});
    await visitor.send(`/tap/${w.ume}/map${AT}`, {});
    await visitor.send(`/tap/${w.ume}/map${AT}`, {}, { Origin: 'https://evil.example' });
    await visitor.send(`/tap/no-such-store/tel${AT}`, {});
    expect(stats()).toEqual({ page_views: 1, tel_taps: 1, map_taps: 1 });
    expect(w.one('SELECT COUNT(*) AS n FROM page_daily_stats').n).toBe(1);
  });
});

describe('D1 のクエリ数', () => {
  // 無料プランは1回の処理で50まで
  it('多店舗のダッシュボードと保存が、50以内に収まる', async () => {
    let count = 0;
    const w = world((d1) => {
      const prepare = d1.prepare.bind(d1);
      d1.prepare = (sql: string) => (count++, prepare(sql));
      return d1;
    });
    w.db.exec("INSERT INTO owner_groups (id, name) VALUES ('g', 'g'); UPDATE sento SET group_id = 'g'");
    w.db.prepare(`INSERT INTO owner_accounts (id, phone, role, group_id) VALUES ('go', ?, 'group_owner', 'g')`).run(OWNER);
    const c = w.client();
    await c.signIn(OWNER);
    const measure = async (path: string, body?: Record<string, string | string[]>) => {
      count = 0;
      expect((await c.send(path, body)).status).toBeLessThan(400);
      return count;
    };
    const base = `/owner/s/${w.ume}`;
    const basic = asForm((await c.send(`${base}/basic`)).html);
    const facility = asForm((await c.send(`${base}/facility`)).html);
    const counts = {
      home: await measure(base),
      basic: await measure(`${base}/basic`, { ...basic, 'sento.name': 'x', wd_open: '14:00', 'price.weekday.adult': '600' }),
      facility: await measure(`${base}/facility`, { ...facility, 'parking.has_parking': '1' }),
      closure: await measure(`${base}/closure`, { action: 'add', date: '2027-01-05' }),
    };
    for (const [name, n] of Object.entries(counts)) expect(n, name).toBeLessThanOrEqual(50);
  });
});
