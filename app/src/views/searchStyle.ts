export const SEARCH_CSS = `
:root{--accent:#E66B5B;--accent-ink:#2B1B12}
body{margin:0;background:#F7F1E6;color:#221F1A;font-family:'Zen Kaku Gothic New',sans-serif;font-size:15px}
a{color:#1D6660}
[hidden]{display:none !important}
h1,h2,.logo,.card h3{font-family:'Shippori Mincho',serif}
h1{margin:0;font-size:38px;line-height:1.35}
h2{margin:0;font-size:24px}
.wrap{max-width:1080px;margin:0 auto;padding:0 24px;box-sizing:border-box}
header{background:#fff;border-bottom:1px solid #E1D5B8}
.logo{display:inline-flex;align-items:center;min-height:68px;font-weight:700;font-size:24px;color:#221F1A;text-decoration:none}
.logo small{font-size:11px;font-weight:500;color:#5B5648;margin-left:6px}
main.wrap{display:flex;flex-direction:column;gap:16px;padding-top:24px}
.hero{background:#EFE5D2;border-bottom:1px solid #E1D5B8}
.hero .wrap{padding-top:48px;padding-bottom:40px}
.hero h1{font-size:44px}
.hero p{color:#5B5648;line-height:1.7}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.small,.guess,.note{font-size:12px;color:#5B5648;line-height:1.7}
.eyebrow{font-size:12px;font-weight:700;color:#5B5648;letter-spacing:.12em}
.button{display:inline-flex;align-items:center;min-height:48px;padding:0 20px;border-radius:12px;background:var(--accent);color:var(--accent-ink);font-weight:700;text-decoration:none}
.region h3{margin:8px 0;font-size:15px}
.region ul{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:0;padding:0;list-style:none}
.region a{display:flex;flex-direction:column;justify-content:center;gap:2px;min-height:56px;padding:8px 10px;border-radius:12px;border:1px solid #E1D5B8;color:#8A8272;text-decoration:none;font-size:14px}
.region .live a{background:#fff;border-color:#CBB98F;color:#221F1A}
.region small{font-size:12px;font-weight:700}
.region .live small{color:#8E2F1C}
.box{background:#fff;border:1px solid #E1D5B8;border-radius:16px}
.wait{padding:40px 16px;text-align:center;line-height:1.8}
.crumbs{font-size:13px}
.total{font-size:16px;font-weight:500;color:#5B5648;margin-left:10px}
.chip{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border-radius:999px;border:1px solid #CBB98F;background:#fff;color:#221F1A;font-family:inherit;font-size:13px;font-weight:700;text-decoration:none;cursor:pointer}
.chip.strong{border-color:#221F1A}
.chip[aria-pressed="true"]{background:#221F1A;border-color:#221F1A;color:#FFF7EF}
.controls{display:flex;flex-direction:column;gap:10px;padding:16px 20px}
.label{font-size:12px;color:#5B5648}
html:not(.js) .js-only{display:none}
.cards{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
.card{position:relative;display:flex;flex-direction:column;gap:8px;padding:16px 20px;min-width:0}
.head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.card h3{display:inline;margin:0 8px 0 0;font-size:20px}
.badge{padding:2px 8px;border-radius:6px;background:#1D6660;color:#fff;font-size:11px;font-weight:700;white-space:nowrap}
.status{flex:none;padding:2px 10px;border-radius:999px;background:#CBB98F;font-size:11px;font-weight:700}
.status.open{background:var(--accent);color:var(--accent-ink)}
.area{font-size:13px;color:#5B5648}
.dist{margin-left:8px;font-weight:700;color:#1D6660}
.facts{display:flex;flex-wrap:wrap;gap:6px 14px;font-weight:700;font-size:14px}
.tags{display:flex;flex-wrap:wrap;gap:6px}
.tags span{padding:2px 10px;border-radius:999px;background:#EFE5D2;font-size:12px}
.more{display:inline-flex;align-items:center;min-height:44px;font-weight:700;font-size:14px}
/* カード（行）のどこをクリックしても詳細ページへ移る（リンクの文字は出さず、リンクをカード全体に広げる） */
.card .more{position:absolute;inset:0;min-height:0;font-size:0;border-radius:16px}
.card .more:focus-visible{outline:2px solid #1D6660;outline-offset:2px}
.card:hover{background:#FFF7EF;border-color:#CBB98F}
footer{padding-top:56px;padding-bottom:40px;font-size:12px;color:#5B5648}
@media (max-width:640px){
  .wrap{padding:0 16px}
  .logo{min-height:64px;font-size:20px}
  h1,.hero h1{font-size:28px}
  h2{font-size:20px}
  .hero .wrap{padding-top:28px;padding-bottom:28px}
  .region ul{grid-template-columns:repeat(2,1fr)}
  .cards{grid-template-columns:1fr;gap:10px}
  .controls{padding:12px}
  .card{padding:14px}
  .card h3{font-size:18px}
}
/* PC（広い画面）：画面幅いっぱいに使い、条件を上に詰め、一覧を1店1行で多く表示する */
@media (min-width:900px){
  body.wide .wrap{max-width:none;padding-left:32px;padding-right:32px}
  body.wide main.wrap{gap:8px;padding-top:12px}
  body.wide .logo{min-height:52px}
  body.wide h1{font-size:24px}
  body.wide h2{font-size:16px}
  body.wide .controls{flex-direction:row;flex-wrap:wrap;align-items:center;gap:8px 28px;padding:8px 16px}
  body.wide .controls>b{font-size:13px}
  body.wide .chip{min-height:32px;padding:0 12px;font-size:12px}
  body.wide .cards{grid-template-columns:1fr;gap:6px}
  body.wide .card{display:grid;grid-template-columns:minmax(260px,2fr) minmax(280px,2.2fr) minmax(200px,1.6fr) minmax(160px,1.4fr);align-items:center;gap:4px 20px;padding:8px 16px}
  body.wide .card h3{font-size:17px}
  /* 名前の長さに関係なく、「スーパー銭湯」と営業状況のバッジを同じ位置にそろえる */
  body.wide .head{display:grid;grid-template-columns:minmax(0,1fr) 88px 80px;justify-content:stretch;gap:4px 10px}
  body.wide .head>span:first-child{display:contents}
  body.wide .head h3{grid-column:1;margin:0}
  body.wide .head .badge{grid-column:2;justify-self:start}
  body.wide .head .status{grid-column:3;justify-self:start}
  body.wide .pr-top .items{grid-template-columns:repeat(4,1fr)}
  body.wide .pr-top .box{padding:8px 12px}
  body.wide footer{padding-top:24px}
}
`;

export const PR_CSS = `
.pr-top{margin:12px 0}
.pr-top h2{font-size:16px;margin:0 0 8px}
.pr-badge{display:inline-block;background:#6b3a1f;color:#fff;font-size:12px;font-weight:700;padding:1px 8px;border-radius:4px;margin-right:6px}
.pr-top .items{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}
.pr-top .box{padding:14px}
.pr-banner{display:none}
@media (max-width:720px){
  .pr-top{display:none}
  .pr-banner{display:block;position:fixed;left:12px;right:12px;bottom:calc(24px + env(safe-area-inset-bottom));z-index:20;background:#fff;border:1px solid #d9c9a8;border-radius:14px;box-shadow:0 4px 16px rgba(0,0,0,.2);overflow:hidden}
  .pr-banner[hidden]{display:none}
  .pr-banner .slides{display:flex;transition:transform .4s}
  .pr-banner .slide{flex:0 0 100%;box-sizing:border-box;padding:12px 44px 22px 14px;display:block;color:inherit;text-decoration:none}
  .pr-banner .slide b{font-size:16px}
  .pr-banner .dots{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:center}
  .pr-banner .dots button{width:36px;height:44px;border:0;background:none;padding:0;position:relative}
  .pr-banner .dots button::after{content:'';position:absolute;left:14px;top:30px;width:8px;height:8px;border-radius:50%;background:#bbb}
  .pr-banner .dots button[aria-current]::after{background:#221F1A}
  .pr-banner .close{position:absolute;top:0;right:0;width:44px;height:44px;border:0;background:none;font-size:20px}
  body.has-pr main{padding-bottom:150px}
}
`;
