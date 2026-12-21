export const THEMES = {
  beni: { accent: '#E66B5B', ink: '#2B1B12' },
  fuji: { accent: '#2B72A1', ink: '#FFF7EF' },
  hinoki: { accent: '#D8C09D', ink: '#2B1B12' },
} as const;

export const CSS = `
body{margin:0;background:#F7F1E6;color:#221F1A;font-family:'Zen Kaku Gothic New',sans-serif;font-size:15px}
a{color:#1D6660}
h1,h2,h3,.mincho{font-family:'Shippori Mincho',serif}
.wrap{max-width:1040px;margin:0 auto;padding:0 24px;box-sizing:border-box}
section{display:flex;flex-direction:column;gap:16px;padding-top:40px}
.eyebrow{font-size:12px;font-weight:700;color:#5B5648;letter-spacing:.12em}
h2{margin:6px 0 0;font-size:30px}
.box{background:#fff;border:1px solid #E1D5B8;border-radius:16px;overflow:hidden}
.pad{padding:20px}
.nav{background:#fff;border-bottom:1px solid #E1D5B8}
.nav .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:12px;padding-bottom:12px}
.nav a{display:inline-flex;align-items:center;min-height:44px;padding:0 10px;color:#221F1A;text-decoration:none;font-size:14px}
.hero{background:#EFE5D2;border-bottom:1px solid #E1D5B8}
.hero .wrap{display:flex;flex-direction:column;gap:12px;padding-top:36px;padding-bottom:36px}
.hero h1{display:inline;margin:0 12px 0 0;font-size:40px}
.unchecked{align-self:flex-start;background:#fff;border:2px solid #C98A1B;border-radius:8px;padding:6px 14px;font-size:14px;font-weight:700;color:#6B4700}
.shut{padding:14px 16px;background:#8E2F1C;color:#FFF7EF;font-weight:700;text-align:center}
.tags{display:flex;flex-wrap:wrap;gap:8px}
.tag{padding:3px 12px;border-radius:999px;background:#fff;border:1px solid #CBB98F;font-size:12px}
.status{padding:3px 12px;border-radius:999px;font-size:12px;font-weight:700;background:#CBB98F}
.status.open{background:var(--accent);color:var(--accent-ink)}
.badge{padding:3px 10px;border-radius:6px;background:#1D6660;color:#fff;font-size:13px;font-weight:700;vertical-align:super}
.quick{margin-top:-20px}
.quick .box{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding:16px 20px;border-color:#CBB98F;box-shadow:0 4px 14px rgba(34,31,26,.08)}
.quick .day{grid-column:1/-1;font-weight:700;font-size:14px}
.quick small{display:block;font-size:11px;font-weight:700;color:#5B5648}
.quick b{line-height:1.5}
.news{border-left:4px solid var(--accent)}
.news > div{display:flex;flex-wrap:wrap;gap:4px 16px;padding:12px 16px;border-bottom:1px solid #E1D5B8;line-height:1.7}
.sauna{display:grid;grid-template-columns:200px 1fr 1fr;gap:12px;align-items:center;padding:14px 20px;border-top:1px solid #E1D5B8}
.sauna.head{background:#EFE5D2;border-top:0;font-size:12px;font-weight:700;color:#5B5648}
.m,.f{border-radius:10px;padding:8px 10px;align-self:stretch;font-size:13px}
.m{background:#EAF4FC}.f{background:#FDEDEF}
.head .m{background:#D6E9F8}.head .f{background:#F8D9DE}
.yes,.no{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;margin-right:8px}
.yes{background:#D5EBE7;color:#13504A}.no{background:#EBE7DE;color:#6F6A5C}
.range{display:block;font-size:11px;color:#5B5648}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.card{background:#fff;border:1px solid #E1D5B8;border-radius:14px;padding:18px 20px;font-size:13px;color:#5B5648;line-height:1.8}
.card h3{margin:0 0 6px;font-family:inherit;font-size:15px;color:#221F1A}
.split{display:grid;grid-template-columns:1fr 1fr;gap:8px;color:#221F1A}
.split .m,.split .f{padding:6px 10px}
table{width:100%;border-collapse:collapse}
th,td{padding:12px 20px;border-top:1px solid #E1D5B8;text-align:left}
thead th{background:#EFE5D2;border-top:0;font-size:12px;color:#5B5648}
tbody th{font-weight:400;color:#5B5648;font-size:13px}
.note{padding:14px 20px;border-top:1px solid #E1D5B8;font-size:13px;color:#5B5648}
.photos input{position:absolute;opacity:0}
.main-photo{display:none;width:100%;aspect-ratio:16/9;max-height:440px;object-fit:cover;border-radius:16px;border:1px solid #E1D5B8}
.thumbs{display:flex;gap:10px;flex-wrap:wrap;margin-top:10px}
.thumbs img{width:96px;height:68px;object-fit:cover;border-radius:10px;border:1px solid #E1D5B8;cursor:pointer}
.monthnav{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.monthnav a{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border:1px solid #CBB98F;border-radius:50%;text-decoration:none;color:#221F1A}
.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));column-gap:4px;row-gap:4px;margin-bottom:8px}
.day-cell{grid-row:1;border-top:1px solid #E1D5B8;padding:4px 6px;font-size:13px;font-weight:700;min-height:28px}
.day-cell.today span{display:inline-block;width:26px;line-height:26px;text-align:center;border-radius:50%;background:var(--accent);color:var(--accent-ink)}
.dow{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center;font-size:13px;font-weight:700;color:#5B5648}
.bar{position:relative;display:block;min-height:32px;padding:2px 8px;border-radius:6px;color:#fff;font-size:12px;line-height:1.3;text-decoration:none;min-width:0;box-sizing:border-box}
.bar > .label{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bar.cont-l{border-top-left-radius:0;border-bottom-left-radius:0}
.bar.cont-r{border-top-right-radius:0;border-bottom-right-radius:0}
.bar.cancelled{border:1px dashed currentColor;text-decoration:line-through}
.tip{display:none;position:absolute;z-index:30;top:calc(100% + 6px);left:0;width:270px;padding:14px;border-radius:12px;background:#fff;color:#221F1A;border:1px solid #CBB98F;box-shadow:0 10px 28px rgba(34,31,26,.22);font-size:13px;line-height:1.7}
.tip.right{left:auto;right:0}
.tip > span{display:block}
@media (hover:hover){.bar:hover{z-index:40}.bar:hover .tip{display:block}}
.more{font-size:12px;font-weight:700;color:#5B5648}
.detail{display:none;scroll-margin-top:16px}
.detail:target{display:block}
.pill{display:inline-block;padding:3px 12px;border-radius:999px;font-size:12px;font-weight:700}
.evlist a{display:flex;align-items:center;gap:12px;min-height:56px;padding:0 20px;border-top:1px solid #E1D5B8;color:#221F1A;text-decoration:none}
.evlist .d{width:84px;flex:none;font-weight:700}
.evlist .t{flex:1;min-width:0}
.sticky{display:none}
.m-only{display:none}
.kind{margin-left:8px;padding:2px 10px;border-radius:999px;background:var(--accent);color:var(--accent-ink);font-size:11px}
footer{padding:40px 16px;font-size:12px;color:#5B5648;text-align:center}
@media (max-width:640px){
  .wrap{padding:0 16px}
  h2{font-size:22px}
  .hero h1{font-size:30px}
  .quick .box{grid-template-columns:1fr 1fr}
  .sauna{grid-template-columns:1fr 1fr;gap:8px;padding:12px}
  .sauna > :first-child{grid-column:1/-1}
  .cards{grid-template-columns:1fr 1fr;gap:8px}
  .card{padding:12px}
  .split{grid-template-columns:1fr}
  th,td{padding:10px 8px;font-size:13px}
  .day-cell{padding:4px 1px}
  .bar{padding:2px 3px;font-size:10px}
  .box.cal{padding:10px}
  body{padding-bottom:84px}
  .m-only{display:revert}
  .pc-only{display:none !important}
  .evlist a{flex-wrap:wrap;align-content:center;row-gap:0;padding:8px 16px}
  .evlist .d{width:100%;font-size:13px}
  .sticky{display:flex;gap:10px;position:fixed;left:0;right:0;bottom:0;padding:12px 16px;background:#fff;border-top:1px solid #E1D5B8;z-index:50}
  .sticky a{flex:1;display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:999px;font-weight:700;text-decoration:none;border:1px solid #221F1A;color:#221F1A}
  .sticky a.primary{border:0;background:var(--accent);color:var(--accent-ink)}
}
`;
