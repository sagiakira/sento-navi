// オーナー画面：ログイン、店舗の権限、基本情報と設備の編集
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { raw } from 'hono/html';
import { OWNER_SESSION_DAYS, iso, issueCode, login, logout, normalizePhone, ownerOfSession } from '../admin/auth';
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
  setCookie(c, COOKIE, token, { path: '/owner', httpOnly: true, sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', maxAge: OWNER_SESSION_DAYS * 86_400 });

const LoginPage = ({ error }: { error?: string }) => (
  <Page title="ログイン" error={error}>
    <form method="post" action="/owner/login" class="box">
      <label>携帯電話の番号<input name="phone" inputmode="tel" autocomplete="tel" required /></label>
      <p><button class="primary big">認証コードを送る</button></p>
    </form>
    <p class="muted">コードを送れるのは、1分に1回、1日5回までです。</p>
    <p>はじめての方は、お店の公開ページの「オーナーの方へ」から申請してください。</p>
  </Page>
);
const VerifyPage = ({ phone, code, error }: { phone: string; code?: string | null; error?: string }) => (
  <Page title="認証コードの入力" error={error}>
    <div class="box">
      <p>登録されている番号なら、ショートメッセージ（SMS）で6桁の数字を送りました。5分以内に入力してください。</p>
      {code ? <p class="warn">開発環境の表示：コードは <b id="dev-code">{code}</b></p> : null}
      <form method="post" action="/owner/verify">
        <input type="hidden" name="phone" value={phone} />
        <label>6桁の数字<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={6} required /></label>
        <p><button class="primary big">ログイン</button></p>
      </form>
      <p><a href="/owner/login">番号を入れ直す</a></p>
    </div>
  </Page>
);

owner.get('/login', (c) => c.html(<LoginPage />));
owner.post('/login', async (c) => {
  const phone = normalizePhone((await form(c)).get('phone'));
  if (c.env.DEV_SHOW_CODE !== '1') return c.html(<LoginPage error="SMSの送信が未設定のため、認証コードを送れません" />, 503);
  return c.html(<VerifyPage phone={phone} code={await issueCode(c.env.DB, phone, 'owner')} />);
});
owner.post('/verify', async (c) => {
  const f = await form(c);
  const phone = normalizePhone(f.get('phone'));
  const token = await login(c.env.DB, phone, f.get('code').trim(), 'owner');
  if (!token) return c.html(<VerifyPage phone={phone} error="数字が違うか、期限が切れています" />, 401);
  keep(c, token);
  return c.redirect('/owner', 303);
});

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
