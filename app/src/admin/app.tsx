// 運営管理画面：ログインと共通の保護、銭湯の一覧と編集
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { SESSION_HOURS, describeDevice, iso, login, logout, normalizeEmail, peekInvite, redeemInvite, redeemRevokeAll, staffOfSession } from './auth';
import { accessEmail, accessRequired } from '../lib/access';
import { mailCode, notifyNewDevice } from '../lib/mail';
import { toCsv } from './csv';
import { edit } from './edit';
import { all, insert, logRow } from './data';
import { CATEGORY, OPERATOR, STATUS } from './fields';
import { billing } from './billing';
import { expand } from './expand';
import { review } from './review';
import { tools } from './tools';
import { Page, form, type AdminEnv, type Ctx } from './ui';

export const admin = new Hono<AdminEnv>();
const COOKIE = 'sn_admin';
const PER_PAGE = 100;

admin.use('*', async (c, next) => {
  // ほかのサイトからの送信を受け付けない
  if (c.req.method === 'POST' && c.req.header('Origin') !== new URL(c.req.url).origin) return c.text('送信元が正しくありません', 403);
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Frame-Options', 'DENY');
  c.header('X-Robots-Tag', 'noindex');
  c.header('Referrer-Policy', 'same-origin');
});

// Cloudflare Access を設定している場合は、Access を通ったアクセスだけを受け付ける
admin.use('*', async (c, next) => {
  if (!accessRequired(c.env)) return next();
  const email = await accessEmail(c.env, c.req.header('Cf-Access-Jwt-Assertion'));
  if (!email) return c.text('運営画面は、Cloudflare Access を通ったアクセスだけが使えます', 403);
  c.set('accessEmail', email);
  await next();
});

/** Access を使うときは、Access で確認されたメールアドレスと、アカウントのメールアドレスが同じ人だけを通す */
const sameAsAccess = (c: Ctx, email: string | null) => !accessRequired(c.env) || (!!email && email === c.get('accessEmail'));

const LoginPage = ({ error }: { error?: string }) => (
  <Page title="ログイン" error={error}>
    <form method="post" action="/admin/login" class="box row">
      <label>メールアドレス<input name="email" type="email" inputmode="email" autocomplete="email" required /></label>
      <button class="primary">ログインコードを送る</button>
    </form>
    <p class="muted">はじめての方は、管理者から届いた招待のメールのリンクを開いてください。</p>
  </Page>
);
const VerifyPage = ({ email, code, error }: { email: string; code?: string | null; error?: string }) => (
  <Page title="ログインコードの入力" error={error}>
    <div class="box">
      <p>登録されているメールアドレスなら、6桁のコードを送りました。10分以内に入力してください。</p>
      {code ? <p class="warn">開発環境の表示：コードは <b id="dev-code">{code}</b></p> : null}
      <form method="post" action="/admin/verify" class="row">
        <input type="hidden" name="email" value={email} />
        <label>コード（6桁）<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={6} required /></label>
        <button class="primary">ログイン</button>
      </form>
      <p><a href="/admin/login">メールアドレスを入れ直す</a></p>
    </div>
  </Page>
);

const keep = (c: Ctx, token: string) =>
  setCookie(c, COOKIE, token, { path: '/admin', httpOnly: true, sameSite: 'Strict', secure: new URL(c.req.url).protocol === 'https:', maxAge: SESSION_HOURS * 3600 });
const labelOf = (c: Ctx) => describeDevice(c.req.header('User-Agent'));

admin.get('/login', (c) => c.html(<LoginPage />));
admin.post('/login', async (c) => {
  const email = normalizeEmail((await form(c)).get('email'));
  const sent = await mailCode(c.env, email, 'staff');
  if (!sent.ok) return c.html(<LoginPage error="メールの送信が未設定のため、ログインコードを送れません" />, 503);
  return c.html(<VerifyPage email={email} code={sent.devCode} />);
});
admin.post('/verify', async (c) => {
  const f = await form(c);
  const email = normalizeEmail(f.get('email'));
  const token = sameAsAccess(c, email) ? await login(c.env.DB, email, f.get('code').trim(), 'staff', labelOf(c)) : null;
  if (!token) return c.html(<VerifyPage email={email} error="コードが違うか、期限が切れています" />, 401);
  keep(c, token);
  const acc = await c.env.DB.prepare('SELECT id FROM owner_accounts WHERE email = ?').bind(email).first<{ id: string }>();
  if (acc) await notifyNewDevice(c.env, new URL(c.req.url).origin, acc.id, 'staff');
  return c.redirect('/admin/stores', 303);
});

// 招待リンク：開いただけでは使わず、ボタンを押したときに端末を登録する
admin.get('/invite/:token', async (c) => {
  const invite = await peekInvite(c.env.DB, c.req.param('token'), 'register', 'staff');
  if (!invite) return c.html(<LoginPage error="この招待リンクは、期限が切れているか、使用済みです。管理者に作り直してもらってください" />, 410);
  return c.html(
    <Page title="この端末を登録する">
      <form method="post" class="box">
        <p>{invite.display_name ?? 'あなた'}さんの端末として、このブラウザを登録します。身に覚えがなければ、閉じてください。</p>
        <p><button class="primary">この端末を登録する</button></p>
      </form>
    </Page>,
  );
});
admin.post('/invite/:token', async (c) => {
  const invite = await peekInvite(c.env.DB, c.req.param('token'), 'register', 'staff');
  const done = invite && sameAsAccess(c, invite.email) ? await redeemInvite(c.env.DB, c.req.param('token'), 'register', 'staff', labelOf(c)) : null;
  if (!done) return c.html(<LoginPage error="この招待リンクは使えません" />, 410);
  keep(c, done.token);
  await notifyNewDevice(c.env, new URL(c.req.url).origin, done.accountId, 'staff');
  return c.redirect('/admin/stores', 303);
});

// 「全端末を解除」のリンク（新しい端末のお知らせメールにある）
admin.get('/revoke/:token', (c) => c.html(
  <Page title="すべての端末を解除する">
    <form method="post" class="box">
      <p>このアカウントでログインしているすべての端末を解除します。そのあと、招待を作り直してもらうまで、ログインできません。</p>
      <p><button class="primary">すべての端末を解除する</button></p>
    </form>
  </Page>,
));
admin.post('/revoke/:token', async (c) =>
  (await redeemRevokeAll(c.env.DB, c.req.param('token')))
    ? c.html(<Page title="解除しました">すべての端末を解除しました。管理者に連絡して、招待を作り直してもらってください。</Page>)
    : c.html(<LoginPage error="このリンクは使えません" />, 410));

admin.use('*', async (c, next) => {
  const token = getCookie(c, COOKIE);
  const staff = token ? await staffOfSession(c.env.DB, token) : null;
  if (!staff) return c.redirect('/admin/login', 303);
  if (!sameAsAccess(c, staff.email)) return c.text('Access で確認されたメールアドレスと、アカウントが一致しません', 403);
  c.set('staff', staff);
  await next();
});

admin.post('/logout', async (c) => {
  await logout(c.env.DB, getCookie(c, COOKIE)!);
  deleteCookie(c, COOKIE, { path: '/admin' });
  return c.redirect('/admin/login', 303);
});
admin.get('/', (c) => c.redirect('/admin/stores'));

const FILTERS = ['q', 'pref', 'category', 'status', 'source', 'confirm'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;
const filtersOf = (c: Ctx) => Object.fromEntries(FILTERS.map((k) => [k, c.req.query(k) ?? ''])) as Filters;

function where(q: Filters) {
  const cond: string[] = [];
  const args: string[] = [];
  const add = (sql: string, value: string) => { cond.push(sql); args.push(value); };
  if (q.q) add('instr(s.name, ?) > 0', q.q);
  if (q.pref) add('s.prefecture_id = ?', q.pref);
  if (q.category) add('s.category = ?', q.category);
  if (q.status) add('s.status = ?', q.status);
  if (q.source) add('s.data_source = ?', q.source);
  if (q.confirm === 'yes') cond.push('s.owner_confirmed_at IS NOT NULL');
  if (q.confirm === 'no') cond.push('s.owner_confirmed_at IS NULL');
  return { sql: cond.length ? `WHERE ${cond.join(' AND ')}` : '', args };
}

type StoreRow = {
  id: string; name: string; name_kana: string; pref: string; municipality: string; address: string | null; phone: string | null; lat: number | null; lng: number | null;
  category: string; operator_type: string; status: string; owner_confirmed_at: string | null; data_source: string; last_verified_at: string; adult_price: number | null;
};
const SELECT = `SELECT s.*, p.name AS pref FROM sento s JOIN prefectures p ON p.id = s.prefecture_id`;
const ORDER = 'ORDER BY s.prefecture_id, s.name_kana, s.id';
const nameOf = (list: [string, string][], v: string) => list.find(([k]) => k === v)?.[1] ?? v;

admin.get('/stores.csv', async (c) => {
  const w = where(filtersOf(c));
  const rows = await all<StoreRow>(c.env.DB, `${SELECT} ${w.sql} ${ORDER}`, ...w.args);
  const csv = toCsv([
    ['店舗名', 'ふりがな', '都道府県', '市区町村', '住所', '電話番号', '緯度', '経度', '区分', '運営主体', 'ステータス', 'お店の確認', 'データソース', '最終確認日', '平日大人', 'ID'],
    ...rows.map((r) => [r.name, r.name_kana, r.pref, r.municipality, r.address, r.phone, r.lat, r.lng, nameOf(CATEGORY, r.category), nameOf(OPERATOR, r.operator_type),
      nameOf(STATUS, r.status), r.owner_confirmed_at ? '確認済み' : '確認前', r.data_source, r.last_verified_at, r.adult_price, r.id]),
  ]);
  return c.body(csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sento.csv"' });
});

admin.get('/stores', async (c) => {
  const q = filtersOf(c);
  const w = where(q);
  const page = Math.max(1, Number(c.req.query('page')) || 1);
  const [rows, total, prefs, sources] = await Promise.all([
    all<StoreRow>(c.env.DB, `${SELECT} ${w.sql} ${ORDER} LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}`, ...w.args),
    all<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM sento s ${w.sql}`, ...w.args),
    all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM prefectures ORDER BY id'),
    all<{ data_source: string }>(c.env.DB, 'SELECT DISTINCT data_source FROM sento ORDER BY data_source'),
  ]);
  const query = new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString();
  const select = (name: keyof Filters, label: string, options: [string, string][]) => (
    <label>{label}
      <select name={name}><option value="">すべて</option>{options.map(([v, l]) => <option value={v} selected={q[name] === v}>{l}</option>)}</select>
    </label>
  );
  return c.html(
    <Page title="銭湯一覧" staff={c.get('staff')} current="stores" ok={c.req.query('ok')} error={c.req.query('error')}>
      <form class="box row" method="get">
        <label>店舗名<input name="q" value={q.q} /></label>
        {select('pref', '都道府県', prefs.map((p) => [String(p.id), p.name]))}
        {select('category', '区分', CATEGORY)}
        {select('status', 'ステータス', STATUS)}
        {select('confirm', 'お店の確認', [['no', '確認前'], ['yes', '確認済み']])}
        {select('source', 'データソース', sources.map((s) => [s.data_source, s.data_source]))}
        <button class="primary">絞り込む</button>
        <a href="/admin/stores">解除</a>
      </form>
      <div class="row" style="margin-bottom:10px">
        <b>{total[0]!.n}件</b>
        <a href="/admin/stores/new">＋ 新規登録</a>
        <a href={`/admin/stores.csv?${query}`}>CSV出力</a>
      </div>
      <form method="post" action="/admin/stores/bulk">
        <input type="hidden" name="back" value={query} />
        <div class="row" style="margin-bottom:8px">
          <span>選んだ銭湯を</span>
          {STATUS.map(([v, l]) => <button name="status" value={v}>{l}にする</button>)}
        </div>
        <div class="scroll"><table>
          <thead><tr>
            <th><input type="checkbox" aria-label="すべて選ぶ" onclick="for(const b of this.form.querySelectorAll('[name=id]'))b.checked=this.checked" /></th>
            <th>銭湯名</th><th>都道府県</th><th>区分</th><th>運営主体</th><th>ステータス</th><th>お店の確認</th><th>データソース</th><th>最終確認日</th><th>不足</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr>
                <td><input type="checkbox" name="id" value={r.id} aria-label={`${r.name}を選ぶ`} /></td>
                <td><a href={`/admin/stores/${r.id}`}>{r.name}</a></td>
                <td>{r.pref} {r.municipality}</td>
                <td>{nameOf(CATEGORY, r.category)}</td>
                <td>{nameOf(OPERATOR, r.operator_type)}</td>
                <td><span class="tag">{nameOf(STATUS, r.status)}</span></td>
                <td><span class={r.owner_confirmed_at ? 'tag' : 'tag alert'}>{r.owner_confirmed_at ? '確認済み' : '確認前'}</span></td>
                <td>{r.data_source}</td>
                <td>{r.last_verified_at}</td>
                <td>{[r.lat == null || r.lng == null ? '位置' : '', r.adult_price == null ? '料金' : ''].filter(Boolean).join('・')}</td>
              </tr>
            ))}
            {rows.length === 0 ? <tr><td colspan={10}>該当する銭湯がありません</td></tr> : null}
          </tbody>
        </table></div>
      </form>
      <div class="row">
        {page > 1 ? <a href={`/admin/stores?${query}&page=${page - 1}`}>‹ 前の{PER_PAGE}件</a> : null}
        {page * PER_PAGE < total[0]!.n ? <a href={`/admin/stores?${query}&page=${page + 1}`}>次の{PER_PAGE}件 ›</a> : null}
      </div>
    </Page>,
  );
});

admin.post('/stores/bulk', async (c) => {
  const f = await form(c);
  const status = f.get('status');
  const ids = f.all('id');
  const back = (key: 'ok' | 'error', message: string) => c.redirect(`/admin/stores?${f.get('back')}&${key}=${encodeURIComponent(message)}`, 303);
  if (!STATUS.some(([v]) => v === status) || !ids.length) return back('error', '銭湯を選んでください');
  const rows = await all<StoreRow>(c.env.DB, `${SELECT} WHERE s.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids));
  const lacking = status === 'published' ? rows.filter((r) => r.lat == null || r.lng == null || r.adult_price == null) : [];
  const targets = rows.filter((r) => r.status !== status && !lacking.includes(r));
  if (targets.length) {
    const actor = { type: 'staff', id: c.get('staff').id } as const;
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE sento SET status = ?, updated_at = ? WHERE id IN (SELECT value FROM json_each(?))').bind(status, iso(), JSON.stringify(targets.map((r) => r.id))),
      insert(c.env.DB, 'update_logs', targets.map((r) => logRow(r.id, 'basic', { 'sento.status': r.status }, { 'sento.status': status }, ['sento.status'], actor))),
    ]);
  }
  const note = lacking.length ? `。緯度・経度か大人料金がないため公開できません：${lacking.map((r) => r.name).join('、')}` : '';
  return back(lacking.length ? 'error' : 'ok', `${targets.length}件を${nameOf(STATUS, status)}にしました${note}`);
});

admin.route('/stores', edit);
admin.route('/', tools);
admin.route('/', review);
admin.route('/', billing);
admin.route('/', expand);
