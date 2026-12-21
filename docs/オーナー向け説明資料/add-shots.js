const fs=require('fs'); const P=__dirname+'/project';
const B={search:'6527ebc7c5b86a6e731fc402ed49f7a2',pc:'42960ec61c7665e921ef0db7d0cc4a62',public:'1bcccf904e5c0e4caee128a4709f0d1b',dash:'93c767de8c64d8c72592c3b5e3402d65'};
const img=(k,w,h,alt)=>`<img src="/_blob/${B[k]}" alt="${alt}" width="${w}" height="${h}">`;
const slide=(id,body)=>fs.writeFileSync(P+'/slides/'+id+'.html',`<section id="${id}">\n${body}\n</section>\n`);
slide('shotsearch',`<h2>探す人には、こう見えます</h2>
<div class="row shots">${img('search',344,680,'検索サイトのスマートフォン画面。神奈川県の銭湯を条件で絞り込む')}
<div class="text"><h3>スマートフォンで探せます</h3><p>近い順に銭湯が並びます。サウナや駐車場などの条件で絞ることもできます。</p><p class="note">画面は見本です。店の数や内容は架空のものです。</p></div></div>`);
slide('shotpage',`<h2>お店のページの見本</h2>
<div class="row shots">${img('pc',935,620,'パソコンで見たお店のページ。店名、営業時間、料金、お知らせ、設備')}${img('public',333,620,'スマートフォンで見たお店のページ')}</div>
<p class="note" style="margin-top:12px">パソコン（左）とスマートフォンの設備の欄（右）の見本です。店名や内容は架空のものです。</p>`);
slide('shotadmin',`<h2>管理画面の見本</h2>
<div class="row shots">${img('dash',1056,660,'オーナー管理画面の最初の画面。今日の表示と臨時休業の登録')}
<div class="text"><h3>開いてすぐわかる</h3><p>今日の営業の表示と、臨時休業の登録が一番上にあります。</p><p class="note">画面は見本です。閲覧の回数は架空の数字です。</p></div></div>`);
if(!fs.readFileSync(P+'/deck.css','utf8').includes('.shots')) fs.appendFileSync(P+'/deck.css',`\n.shots{gap:48px;align-items:flex-start}\n.shots img{object-fit:contain;border:2px solid #CBB98F;border-radius:12px}\n.shots .text{flex:1}\n.shots .text .note{margin-top:32px}`);
const d=JSON.parse(fs.readFileSync(P+'/deck.json','utf8'));
d.order=d.order.filter(x=>!x.startsWith('shot'));
const after=(a,n)=>d.order.splice(d.order.indexOf(a)+1,0,n); after('about','shotsearch'); after('page','shotpage'); after('edit','shotadmin');
fs.writeFileSync(P+'/deck.json',JSON.stringify(d,null,1));
let pv=fs.readFileSync('preview.js','utf8');
const map=JSON.stringify(Object.fromEntries(Object.entries(B).map(([k,v])=>[v,'project/img/'+k+'.jpg'])));
if(!pv.includes('_blob')) pv=pv.replace("fs.writeFileSync(path.join(",`fs.writeFileSync(path.join(__dirname,'.tmp'),'');fs.unlinkSync(path.join(__dirname,'.tmp'));\nconst MAP=${map};\nfs.writeFileSync(path.join(`).replace("'銭湯ナビ_オーナー様向けご説明.html'),html)","'銭湯ナビ_オーナー様向けご説明.html'),html.replace(/\\/_blob\\/([0-9a-f]+)/g,(m,id)=>MAP[id]))");
fs.writeFileSync('preview.js',pv); console.log(d.order.length, d.order.join(','));
