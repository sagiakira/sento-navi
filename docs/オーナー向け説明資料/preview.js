const fs=require('fs'), path=require('path'); const P=path.join(__dirname,'project');
const d=JSON.parse(fs.readFileSync(P+'/deck.json','utf8'));
const html=`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>銭湯ナビ オーナー様向けご説明</title><link rel="stylesheet" href="${d.faces['noto-sans-jp'].href}"><style>
body{margin:0;background:#888}*{box-sizing:border-box}
${fs.readFileSync(P+'/deck.css','utf8')}
section{width:1920px;height:1080px;overflow:hidden;position:relative;margin:0 auto 24px}
aside{display:none}
@page{size:1920px 1080px;margin:0}@media print{body{background:none}section{margin:0;page-break-after:always;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@media screen{body{zoom:.5}}
</style></head><body>
${d.order.map(id=>fs.readFileSync(P+'/slides/'+id+'.html','utf8')).join('')}</body></html>`;
fs.writeFileSync(path.join(__dirname,'.tmp'),'');fs.unlinkSync(path.join(__dirname,'.tmp'));
const MAP={"6527ebc7c5b86a6e731fc402ed49f7a2":"project/img/search.jpg","42960ec61c7665e921ef0db7d0cc4a62":"project/img/pc.jpg","1bcccf904e5c0e4caee128a4709f0d1b":"project/img/public.jpg","93c767de8c64d8c72592c3b5e3402d65":"project/img/dash.jpg"};
fs.writeFileSync(path.join(__dirname,'銭湯ナビ_オーナー様向けご説明.html'),html.replace(/\/_blob\/([0-9a-f]+)/g,(m,id)=>MAP[id]));
