// オーナー画面の共通部品。高齢の方も使えるように、文字とボタンを大きくする
import type { Context } from 'hono';
import { raw } from 'hono/html';
import type { FC, PropsWithChildren } from 'hono/jsx';
import type { Owner } from '../admin/auth';

export type Store = { id: string; name: string; municipality: string; status: string; owner_confirmed_at: string | null };
export type OwnerEnv = {
  Bindings: { DB: D1Database; BUCKET: R2Bucket; DEV_SHOW_CODE?: string; ALLOW_DEBUG_CLOCK?: string; PAYMENT_PROVIDER?: string; NOTIFIER?: string };
  Variables: { owner: Owner; stores: Store[]; store: Store };
};
export type Ctx = Context<OwnerEnv>;

const CSS = `
body{margin:0;font-family:sans-serif;font-size:17px;line-height:1.7;background:#F7F1E6;color:#221F1A}
a{color:#1D6660}
header{background:#221F1A;color:#FFF7EF;padding:8px 16px}
header .top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px}
header form{margin:0}
nav{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
nav a{display:inline-flex;align-items:center;min-height:48px;padding:0 14px;color:#FFF7EF;text-decoration:none;border-radius:8px}
nav a[aria-current]{background:#FFF7EF;color:#221F1A;font-weight:700}
main{max-width:860px;margin:0 auto;padding:16px 14px 80px}
h1{font-size:24px;margin:8px 0 14px}h2{font-size:19px;margin:0 0 10px}
.box{background:#fff;border:1px solid #DDD5C3;border-radius:14px;padding:16px;margin-bottom:16px}
.row{display:flex;flex-wrap:wrap;gap:12px;align-items:end;margin-bottom:8px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
label{display:flex;flex-direction:column;gap:4px;font-size:15px}
label.check{flex-direction:row;align-items:center;min-height:44px}
input,select,textarea,button,.button{font:inherit;min-height:48px;padding:6px 12px;border:1px solid #BBB19A;border-radius:10px;background:#fff;color:#221F1A;box-sizing:border-box}
input[type=checkbox],input[type=radio]{min-height:0;width:22px;height:22px}
textarea{min-height:110px;width:100%}
button,.button{cursor:pointer;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
.primary{background:#221F1A;color:#fff;border-color:#221F1A}
.big{width:100%;min-height:60px;font-size:20px}
.ok,.ng,.warn{padding:12px 16px;border-radius:10px;margin-bottom:14px}
.ok{background:#DDEFE9}.ng{background:#F7DDD6}.warn{background:#FBEFD0}
.status{font-size:26px;font-weight:700}
.muted{color:#5B5648;font-size:15px}
table{width:100%;border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid #EAE3D3;text-align:left}
.thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.thumbs img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px}
`;

/** 入力を変えたまま画面を離れるときに確認する */
export const UNSAVED_SCRIPT = `(function () {
  var dirty = false;
  document.querySelectorAll('form[data-unsaved]').forEach(function (f) {
    f.addEventListener('input', function () { dirty = true; });
    f.addEventListener('submit', function () { dirty = false; });
  });
  addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
})();`;

const NAV = [['', 'ホーム'], ['basic', '基本情報'], ['facility', '設備'], ['notices', 'お知らせ'], ['events', 'イベント'], ['photos', '写真'], ['contract', '契約・請求']] as const;

type Props = { title: string; store?: Store; stores?: Store[]; current?: string; ok?: string | undefined; error?: string | undefined };

export const Page: FC<PropsWithChildren<Props>> = (p) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{p.title}｜銭湯ナビ オーナー画面</title>
      <style>{raw(CSS)}</style>
    </head>
    <body>
      <header>
        <div class="top">
          <b>銭湯ナビ オーナー画面{p.store ? `｜${p.store.name}` : ''}</b>
          {p.store ? <span><a href="/owner/devices" style="color:#FFF7EF;margin-right:14px">端末の管理</a><form method="post" action="/owner/logout" style="display:inline"><button>ログアウト</button></form></span> : null}
        </div>
        {p.stores && p.stores.length > 1 ? (
          <nav aria-label="管理する銭湯">
            {p.stores.map((s) => <a href={`/owner/s/${s.id}`} aria-current={s.id === p.store?.id ? 'true' : undefined}>{s.name}</a>)}
          </nav>
        ) : null}
        {p.store ? (
          <nav>
            {NAV.map(([k, label]) => <a href={`/owner/s/${p.store!.id}${k ? `/${k}` : ''}`} aria-current={p.current === k ? 'page' : undefined}>{label}</a>)}
          </nav>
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
