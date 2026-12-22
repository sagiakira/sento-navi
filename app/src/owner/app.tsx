// オーナー画面：ログイン、店舗の権限、基本情報と設備の編集
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { raw } from 'hono/html';
import { ADD_DEVICE_MINUTES, OWNER_SESSION_DAYS, confirmWithCode, createInvite, describeDevice, devicesOf, iso, login, logout, normalizeEmail, ownerOfSession, peekInvite, recentlyConfirmed, redeemInvite, redeemRevokeAll, revokeDevice } from '../admin/auth';
import { getNotifier } from '../lib/pay';
import { mailCode, notifyNewDevice } from '../lib/mail';
import { all, friendly, save, snapshot, type Kind } from '../admin/data';
import { FacilityFields, HoursForm, PriceFields, parseFacility, parseHours, parsePrice } from '../admin/edit';
import { BASIC, labelOf, parseField, type Value, type Values } from '../admin/fields';
import { Input, form, type Form } from '../admin/ui';
import { content } from './content';
import { contract } from './contract';
import { dashboard } from './dashboard';
import { Page, UNSAVED_SCRIPT, type Ctx, type OwnerEnv, type Store } from './ui';

export const owner = new Hono<OwnerEnv>();
const COOKIE = 'sn_owner';
const BASIC_OWNER = ['name', 'category', 'address', 'phone', 'description', 'bath_note', 'theme_color', 'official_url', 'sns_url']
  .map((col) => BASIC.find((f) => f.col === col)!);

owner.use('*', async (c, next) => {
  if (c.req.method === 'POST' && c.req.header('Origin') !== new URL(c.req.url).origin) return c.text('送信元が正しくありません', 403);
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Frame-Options', 'DENY');
  c.header('X-Robots-Tag', 'noindex');
  c.header('Referrer-Policy', 'same-origin');
});

const keep = (c: Ctx, token: string) =>
  setCookie(c, COOKIE, token, { path: '/owner', httpOnly: true, sameSite: 'Strict', secure: new URL(c.req.url).protocol === 'https:', maxAge: OWNER_SESSION_DAYS * 86_400 });
const deviceLabel = (c: Ctx) => describeDevice(c.req.header('User-Agent'));

const LoginPage = ({ error }: { error?: string }) => (
  <Page title="ログイン" error={error}>
    <form method="post" action="/owner/login" class="box">
      <label>メールアドレス<input name="email" type="email" inputmode="email" autocomplete="email" required /></label>
      <p><button class="primary big">ログインコードを送る</button></p>
    </form>
    <p class="muted">コードを送れるのは、1分に1回、1日5回までです。登録した端末では、このコードは要りません。</p>
    <p>はじめての方は、お店の公開ページの「オーナーの方へ」から申請してください。承認されると、登録したメールアドレスに招待のメールが届きます。</p>
  </Page>
);
const VerifyPage = ({ email, code, error }: { email: string; code?: string | null; error?: string }) => (
  <Page title="ログインコードの入力" error={error}>
    <div class="box">
      <p>登録されているメールアドレスなら、6桁の数字をメールで送りました。10分以内に入力してください。</p>
      {code ? <p class="warn">開発環境の表示：コードは <b id="dev-code">{code}</b></p> : null}
      <form method="post" action="/owner/verify">
        <input type="hidden" name="email" value={email} />
        <label>6桁の数字<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={6} required /></label>
        <p><button class="primary big">ログイン</button></p>
      </form>
      <p><a href="/owner/login">メールアドレスを入れ直す</a></p>
    </div>
  </Page>
);

owner.get('/login', (c) => c.html(<LoginPage />));
owner.post('/login', async (c) => {
  const email = normalizeEmail((await form(c)).get('email'));
  const sent = await mailCode(c.env, email, 'owner');
  if (!sent.ok) return c.html(<LoginPage error="メールの送信が未設定のため、ログインコードを送れません" />, 503);
  return c.html(<VerifyPage email={email} code={sent.devCode} />);
});
owner.post('/verify', async (c) => {
  const f = await form(c);
  const email = normalizeEmail(f.get('email'));
  const token = await login(c.env.DB, email, f.get('code').trim(), 'owner', deviceLabel(c));
  if (!token) return c.html(<VerifyPage email={email} error="数字が違うか、期限が切れています" />, 401);
  keep(c, token);
  const acc = await c.env.DB.prepare('SELECT id FROM owner_accounts WHERE email = ?').bind(email).first<{ id: string }>();
  if (acc) await notifyNewDevice(c.env, new URL(c.req.url).origin, acc.id, 'owner');
  return c.redirect('/owner', 303);
});

// 招待リンク（運営が出す）と、端末の追加リンク（登録済みの端末が出す）。開いただけでは使わず、ボタンで登録する
const INVITE_KINDS = { invite: 'register', add: 'add_device' } as const;
for (const [path, purpose] of Object.entries(INVITE_KINDS)) {
  owner.get(`/${path}/:token`, async (c) => {
    const invite = await peekInvite(c.env.DB, c.req.param('token'), purpose, 'owner');
    if (!invite) return c.html(<LoginPage error="このリンクは、期限が切れているか、使用済みです。運営か、登録済みの端末から作り直してください" />, 410);
    return c.html(
      <Page title="この端末を登録する">
        <form method="post" class="box">
          <p>{invite.display_name ?? 'あなた'}さんの端末として、このスマホ・パソコンを登録します。身に覚えがなければ、閉じてください。</p>
          {purpose === 'register' ? <p class="muted">この招待を使うと、これまで登録していた端末はすべて解除されます。</p> : null}
          <p><button class="primary big">この端末を登録する</button></p>
        </form>
      </Page>,
    );
  });
  owner.post(`/${path}/:token`, async (c) => {
    const done = await redeemInvite(c.env.DB, c.req.param('token'), purpose, 'owner', deviceLabel(c));
    if (!done) return c.html(<LoginPage error="このリンクは使えません" />, 410);
    keep(c, done.token);
    await notifyNewDevice(c.env, new URL(c.req.url).origin, done.accountId, 'owner');
    return c.redirect('/owner', 303);
  });
}

// 「全端末を解除」のリンク（新しい端末のお知らせメールにある）
owner.get('/revoke/:token', (c) => c.html(
  <Page title="すべての端末を解除する">
    <form method="post" class="box">
      <p>このアカウントでログインしているすべての端末を解除します。そのあと、運営に連絡して、招待を作り直してもらってください。</p>
      <p><button class="primary big">すべての端末を解除する</button></p>
    </form>
  </Page>,
));
owner.post('/revoke/:token', async (c) =>
  (await redeemRevokeAll(c.env.DB, c.req.param('token')))
    ? c.html(<Page title="解除しました">すべての端末を解除しました。運営に連絡して、招待を作り直してもらってください。</Page>)
    : c.html(<LoginPage error="このリンクは使えません" />, 410));

/** ログインしているアカウントが扱える店舗だけを載せる。ここ以外で権限を広げない */
owner.use('*', async (c, next) => {
  const token = getCookie(c, COOKIE);
  const account = token ? await ownerOfSession(c.env.DB, token) : null;
  if (!account) return c.redirect('/owner/login', 303);
  keep(c, token!);
  const stores = await all<Store>(c.env.DB,
    `SELECT id, name, municipality, status, owner_confirmed_at FROM sento WHERE ${account.role === 'owner' ? 'id' : 'group_id'} = ? ORDER BY name_kana`,
    account.role === 'owner' ? account.sento_id : account.group_id);
  c.set('owner', account);
  c.set('stores', stores);
  await next();
});

owner.post('/logout', async (c) => {
  await logout(c.env.DB, getCookie(c, COOKIE)!);
  deleteCookie(c, COOKIE, { path: '/owner' });
  return c.redirect('/owner/login', 303);
});
// ---- 重要な操作の再確認（メールのコード）。契約・解約・端末の変更の前に求める ----
const sessionToken = (c: Ctx) => getCookie(c, COOKIE)!;
const needsConfirm = /^\/owner\/(devices\/(add|revoke)|s\/[^/]+\/contract\/(apply|card|cancel|undo))$/;
owner.use('*', async (c, next) => {
  if (c.req.method !== 'POST' || !needsConfirm.test(new URL(c.req.url).pathname)) return next();
  if (await recentlyConfirmed(c.env.DB, sessionToken(c))) return next();
  const back = c.req.path.startsWith('/owner/devices') ? '/owner/devices' : c.req.path.replace(/\/[^/]+$/, '');
  return c.redirect(`/owner/confirm?next=${encodeURIComponent(back)}`, 303);
});

const safeNext = (v: string | undefined) => (v && /^\/owner\/[A-Za-z0-9/_-]*$/.test(v) ? v : '/owner');
const ConfirmPage = ({ next, sent, code, error }: { next: string; sent: boolean; code?: string | null; error?: string }) => (
  <Page title="確認のコード" error={error}>
    <div class="box">
      <p>大切な操作のため、登録したメールアドレスに送る6桁の数字で、確認をお願いします。</p>
      {sent ? (
        <form method="post" action="/owner/confirm">
          <input type="hidden" name="next" value={next} />
          {code ? <p class="warn">開発環境の表示：コードは <b id="dev-code">{code}</b></p> : null}
          <label>6桁の数字<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={6} required /></label>
          <p><button class="primary big">確認する</button></p>
        </form>
      ) : (
        <form method="post" action="/owner/confirm/send">
          <input type="hidden" name="next" value={next} />
          <p><button class="primary big">確認のコードを送る</button></p>
        </form>
      )}
    </div>
  </Page>
);
owner.get('/confirm', (c) => c.html(<ConfirmPage next={safeNext(c.req.query('next'))} sent={false} />));
owner.post('/confirm/send', async (c) => {
  const f = await form(c);
  const sent = await mailCode(c.env, c.get('owner').email ?? '', 'owner', 'confirm');
  if (!sent.ok) return c.html(<ConfirmPage next={safeNext(f.get('next'))} sent={false} error="メールの送信が未設定のため、コードを送れません" />, 503);
  return c.html(<ConfirmPage next={safeNext(f.get('next'))} sent code={sent.devCode} />);
});
owner.post('/confirm', async (c) => {
  const f = await form(c);
  const next = safeNext(f.get('next'));
  if (!(await confirmWithCode(c.env.DB, sessionToken(c), c.get('owner').email ?? '', f.get('code').trim()))) {
    return c.html(<ConfirmPage next={next} sent error="数字が違うか、期限が切れています" />, 401);
  }
  return c.redirect(`${next}?ok=${encodeURIComponent('確認しました。もう一度、操作してください')}`, 303);
});

// ---- 端末の管理 ----
owner.get('/devices', async (c) => {
  const devices = await devicesOf(c.env.DB, c.get('owner').id, sessionToken(c));
  const url = c.req.query('link');
  return c.html(
    <Page title="端末の管理" ok={c.req.query('ok')} error={c.req.query('error')}>
      <div class="box">
        <h2>登録している端末</h2>
        <p class="muted">登録した端末では、ログインコードなしで入れます。使っていない端末や、心当たりのない端末は解除してください。</p>
        <table>
          <thead><tr><th>端末</th><th>登録した日</th><th>最後に使った日</th><th></th></tr></thead>
          <tbody>
            {devices.map((d) => (
              <tr>
                <td>{d.label ?? '（不明）'}{d.current ? '　← いま使っている端末' : ''}</td>
                <td>{d.created_at.slice(0, 10)}</td>
                <td>{(d.last_seen_at ?? d.created_at).slice(0, 10)}</td>
                <td>{d.current ? null : <form method="post" action="/owner/devices/revoke"><input type="hidden" name="id" value={d.id} /><button>解除</button></form>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="box">
        <h2>別の端末を追加する</h2>
        <p>パソコンとスマホなど、もう1台を登録します。登録のメールアドレスに、{ADD_DEVICE_MINUTES}分だけ使えるリンクを送ります。追加したい端末でメールを開いて、リンクを押してください。</p>
        <form method="post" action="/owner/devices/add"><button class="primary">リンクをメールで送る</button></form>
        {url ? <p class="warn">開発環境の表示：<a id="add-link" href={url}>{url}</a></p> : null}
      </div>
    </Page>,
  );
});
owner.post('/devices/revoke', async (c) => {
  await revokeDevice(c.env.DB, c.get('owner').id, (await form(c)).get('id'));
  return c.redirect(`/owner/devices?ok=${encodeURIComponent('解除しました')}`, 303);
});
owner.post('/devices/add', async (c) => {
  const account = c.get('owner');
  const token = await createInvite(c.env.DB, account.id, 'add_device', account.id);
  const link = `${new URL(c.req.url).origin}/owner/add/${token}`;
  const notifier = getNotifier(c.env);
  if (notifier && account.email) await notifier.send(account.email, `【銭湯ナビ】別の端末を登録するリンクです（${ADD_DEVICE_MINUTES}分・1回だけ使えます）。\n${link}\n\n心当たりがない場合は、このメールを無視してください。`, '【銭湯ナビ】端末の追加');
  if (!notifier && c.env.DEV_SHOW_CODE !== '1') return c.redirect(`/owner/devices?error=${encodeURIComponent('メールの送信が未設定のため、リンクを送れません')}`, 303);
  const dev = c.env.DEV_SHOW_CODE === '1' ? `&link=${encodeURIComponent(link)}` : '';
  return c.redirect(`/owner/devices?ok=${encodeURIComponent('メールを送りました')}${dev}`, 303);
});

owner.get('/', (c) => {
  const [first] = c.get('stores');
  return first ? c.redirect(`/owner/s/${first.id}`) : c.html(<Page title="管理する銭湯がありません">運営にお問い合わせください。</Page>);
});

const store = new Hono<OwnerEnv>();
store.use('*', async (c, next) => {
  const found = c.get('stores').find((s) => s.id === c.req.param('sid'));
  // ほかの店の ID は、存在しない場合と同じ応答にする
  if (!found) return c.text('ページが見つかりません', 404);
  c.set('store', found);
  await next();
});

const back = (c: Ctx, path: string, key: 'ok' | 'error', message: string) =>
  c.redirect(`/owner/s/${c.get('store').id}${path}?${key}=${encodeURIComponent(message)}`, 303);
const props = (c: Ctx, current: string) => ({ store: c.get('store'), stores: c.get('stores'), current, ok: c.req.query('ok'), error: c.req.query('error') });
const confirm = (c: Ctx) => c.env.DB.prepare('UPDATE sento SET owner_confirmed_at = ? WHERE id = ?').bind(iso(), c.get('store').id).run();

store.post('/confirm', async (c) => {
  await confirm(c);
  return back(c, '', 'ok', '確認しました。ありがとうございます。');
});

async function basicValues(c: Ctx): Promise<Values> {
  const id = c.get('store').id;
  const [basic, hours, price] = await Promise.all((['basic', 'hours', 'price'] as const).map((k) => snapshot(c.env.DB, id, k)));
  return { ...Object.fromEntries(BASIC_OWNER.map((f) => [`sento.${f.col}`, basic![`sento.${f.col}`] ?? null])), ...hours, ...price };
}

store.get('/basic', async (c) => {
  const v = await basicValues(c);
  return c.html(
    <Page title="基本情報" {...props(c, 'basic')}>
      <form method="post" data-unsaved>
        <input type="hidden" name="base" value={JSON.stringify(v)} />
        <div class="box"><h2>お店の情報</h2><div class="grid">{BASIC_OWNER.map((f) => <Input name={`sento.${f.col}`} field={f} value={v[`sento.${f.col}`]} />)}</div></div>
        <HoursForm v={v} />
        <PriceFields v={v} />
        <p class="warn">保存すると、すぐ公開ページに反映されます。料金や住所は来店の判断に使われます。正しいかご確認ください。</p>
        <button class="primary big">保存する</button>
      </form>
      <script>{raw(UNSAVED_SCRIPT)}</script>
    </Page>,
  );
});

const show = (x: Value | undefined) => (x == null ? '未登録' : String(x));
const kindOf = (key: string): Kind => (key.startsWith('price.') ? 'price' : key.startsWith('hours.') || key === 'sento.hours_mode' || key === 'sento.closed_days' ? 'hours' : 'basic');

/**
 * 画面を開いた後に運営が同じ項目を変えていたら、どちらを残すか選んでもらう。
 * 自分が変えた項目だけを書くので、変えていない項目の運営の変更は残る。
 */
async function saveEdited(c: Ctx, f: Form, path: string, parsed: Values, current: Values) {
  let base: Values;
  try {
    base = JSON.parse(f.get('base')) as Values;
  } catch {
    return back(c, path, 'error', 'もう一度入力してください');
  }
  const mine = Object.keys(parsed).filter((k) => parsed[k] !== (base[k] ?? null));
  const conflicts = mine.filter((k) => (current[k] ?? null) !== (base[k] ?? null) && (current[k] ?? null) !== parsed[k]);
  const resolve = f.get('resolve');
  if (conflicts.length && !resolve) {
    return c.html(
      <Page title="入力中に、運営が同じ項目を変更しました" {...props(c, path.slice(1))}>
        <div class="box"><table>
          <tr><th>項目</th><th>自分の入力</th><th>運営の内容</th></tr>
          {conflicts.map((k) => <tr><td>{labelOf(k)}</td><td>{show(parsed[k])}</td><td>{show(current[k])}</td></tr>)}
        </table></div>
        <form method="post">
          {f.entries().filter(([name]) => name !== 'resolve').map(([name, value]) => <input type="hidden" name={name} value={value} />)}
          <p><button class="primary big" name="resolve" value="mine">自分の入力で保存する</button></p>
          <p><button class="big button" name="resolve" value="theirs">運営の内容を残して保存する</button></p>
        </form>
      </Page>,
    );
  }
  const keys = resolve === 'theirs' ? mine.filter((k) => !conflicts.includes(k)) : mine;
  const actor = { type: 'owner', id: c.get('owner').id } as const;
  let changed = false;
  try {
    for (const kind of ['basic', 'hours', 'price', 'facility'] as const) {
      const values = Object.fromEntries(keys.filter((k) => (path === '/facility' ? 'facility' : kindOf(k)) === kind).map((k) => [k, parsed[k]!]));
      if (Object.keys(values).length) changed = (await save(c.env.DB, c.get('store').id, kind, values, actor)) || changed;
    }
  } catch (e) {
    return back(c, path, 'error', friendly(e));
  }
  await confirm(c);
  return back(c, path, 'ok', changed ? '保存しました。公開ページに反映されています。' : '変更はありません。内容を確認済みにしました。');
}

store.post('/basic', async (c) => {
  const f = await form(c);
  const errors: string[] = [];
  const parsed: Values = Object.fromEntries(BASIC_OWNER.map((x) => [`sento.${x.col}`, parseField(x, f.get(`sento.${x.col}`), errors)]));
  Object.assign(parsed, parseHours(f, errors), parsePrice(f, errors));
  if (errors.length) return back(c, '/basic', 'error', errors.join('、'));
  return saveEdited(c, f, '/basic', parsed, await basicValues(c));
});

store.get('/facility', async (c) => {
  const [v, baths, methods] = await Promise.all([
    snapshot(c.env.DB, c.get('store').id, 'facility'),
    all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM bath_types ORDER BY id'),
    all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM payment_methods ORDER BY id'),
  ]);
  return c.html(
    <Page title="設備情報" {...props(c, 'facility')}>
      <form method="post" data-unsaved>
        <input type="hidden" name="base" value={JSON.stringify(v)} />
        <FacilityFields v={v} baths={baths} methods={methods} />
        <button class="primary big">保存する</button>
      </form>
      <script>{raw(UNSAVED_SCRIPT)}</script>
    </Page>,
  );
});
store.post('/facility', async (c) => {
  const f = await form(c);
  const errors: string[] = [];
  const parsed = parseFacility(f, errors);
  if (errors.length) return back(c, '/facility', 'error', errors.join('、'));
  return saveEdited(c, f, '/facility', parsed, await snapshot(c.env.DB, c.get('store').id, 'facility'));
});

store.route('/', dashboard);
store.route('/', content);
store.route('/', contract);
owner.route('/s/:sid', store);
