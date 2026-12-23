import type { Context } from 'hono';
import { raw } from 'hono/html';
import type { FC, PropsWithChildren } from 'hono/jsx';
import type { Staff } from './auth';
import type { Field, Value } from './fields';

export type AdminEnv = {
  Bindings: { DB: D1Database; DEV_SHOW_CODE?: string; BUCKET: R2Bucket; PAYMENT_PROVIDER?: string; NOTIFIER?: string; ALLOW_DEBUG_CLOCK?: string; ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string; ACCESS_JWKS?: string };
  Variables: { staff: Staff; accessEmail?: string };
};
export type Ctx = Context<AdminEnv>;

export const form = async (c: { req: { formData: () => Promise<FormData> } }) => {
  const data = await c.req.formData();
  return {
    get: (name: string) => { const v = data.get(name); return typeof v === 'string' ? v : ''; },
    all: (name: string) => data.getAll(name).filter((v): v is string => typeof v === 'string'),
    entries: () => [...(data as unknown as Iterable<[string, unknown]>)].filter((e): e is [string, string] => typeof e[1] === 'string'),
    file: (name: string) => { const v = data.get(name) as unknown; return v && typeof v !== 'string' ? (v as Blob) : null; },
  };
};
export type Form = Awaited<ReturnType<typeof form>>;

const CSS = `
body{margin:0;font-family:sans-serif;font-size:14px;background:#F4F1EA;color:#221F1A}
a{color:#1D6660}
header{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;padding:8px 20px;background:#221F1A;color:#FFF7EF}
header a{color:#FFF7EF;text-decoration:none;padding:8px 4px}
header a[aria-current]{border-bottom:3px solid #E66B5B;font-weight:700}
header form{margin-left:auto;display:flex;gap:8px;align-items:center}
main{max-width:1200px;margin:0 auto;padding:16px 20px 60px}
h1{font-size:22px}h2{font-size:16px;margin:0 0 10px}
.box{background:#fff;border:1px solid #DDD5C3;border-radius:10px;padding:14px 16px;margin-bottom:14px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:end}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:#5B5648}
label.check{flex-direction:row;align-items:center;font-size:14px;color:#221F1A}
input,select,textarea,button{font:inherit;padding:6px 8px;border:1px solid #BBB19A;border-radius:6px;background:#fff;color:#221F1A}
textarea{min-height:64px}
button,.button{cursor:pointer;padding:7px 14px}
button.primary{background:#221F1A;color:#fff;border-color:#221F1A}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;background:#fff}
th,td{border-bottom:1px solid #EAE3D3;padding:7px 8px;text-align:left;vertical-align:top;font-size:13px}
th{background:#EFE9DA;white-space:nowrap}
.ok,.ng,.warn{padding:10px 14px;border-radius:8px;margin-bottom:12px}
.ok{background:#DDEFE9}.ng{background:#F7DDD6}.warn{background:#FBEFD0}
.tag{display:inline-block;padding:1px 8px;border-radius:999px;background:#EFE9DA;font-size:12px;white-space:nowrap}
.tag.alert{background:#F7DDD6;color:#8E2F1C}
`;

const NAV = [['stores', '銭湯一覧'], ['claims', 'オーナー申請'], ['logs', '更新情報'], ['events', 'イベント管理'], ['import', 'データ取り込み'], ['master', 'マスタ管理'], ['unions', '組合'], ['accounts', 'アカウント']] as const;
// 契約と請求は管理者だけ
const ADMIN_NAV = [['contracts', '契約・請求'], ['pricing', '料金設定'], ['groups', 'グループ'], ['billing-notices', '料金の予告'], ['pr', 'PR枠']] as const;

export const Page: FC<PropsWithChildren<{ title: string; staff?: Staff; current?: string; ok?: string | undefined; error?: string | undefined }>> = (p) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{p.title}｜運営管理画面</title>
      <style>{raw(CSS)}</style>
    </head>
    <body>
      <header>
        <b>銭湯ナビ 運営</b>
        {p.staff ? (
          <>
            {[...NAV, ...(p.staff.role === 'admin' ? ADMIN_NAV : [])].filter(([k]) => k !== 'accounts' || p.staff!.role === 'admin').map(([k, label]) => (
              <a href={`/admin/${k}`} aria-current={p.current === k ? 'page' : undefined}>{label}</a>
            ))}
            <form method="post" action="/admin/logout">
              <span>{p.staff.display_name ?? p.staff.email ?? p.staff.phone}（{p.staff.role}）</span>
              <button>ログアウト</button>
            </form>
          </>
        ) : null}
      </header>
      <main>
        <h1>{p.title}</h1>
        {p.ok ? <div class="ok" role="status">{p.ok}</div> : null}
        {p.error ? <div class="ng" role="alert">{p.error}</div> : null}
        {p.children}
      </main>
    </body>
  </html>
);

export const Input: FC<{ name: string; field: Field; value: Value | undefined }> = ({ name, field, value }) => {
  const v = value == null ? '' : String(value);
  const options: [string, string][] | null = field.type === 'bool' ? [['1', 'あり'], ['0', 'なし']] : field.type === 'select' ? (field.options ?? []) : null;
  return (
    <label>
      {field.label}
      {options ? (
        <select name={name}>
          {field.required ? null : <option value="">未登録</option>}
          {options.map(([o, label]) => <option value={o} selected={o === v}>{label}</option>)}
        </select>
      ) : field.type === 'area' ? (
        <textarea name={name}>{v}</textarea>
      ) : (
        <input name={name} value={v} type={field.type === 'date' ? 'date' : 'text'} inputmode={field.type === 'int' ? 'numeric' : field.type === 'float' ? 'decimal' : undefined} />
      )}
    </label>
  );
};
