const fs=require('fs'); const P=__dirname+'/project';
const card=(h,t)=>`<div class="card"><h3>${h}</h3><p>${t}</p></div>`;
fs.writeFileSync(P+'/slides/strength.html',`<section id="strength">
<h2>銭湯ナビならではの4つの強み</h2>
<div class="row">
${card('銭湯のための検索','サウナ、水風呂、レンタルタオルなど、銭湯選びで知りたい条件で探せます。')}
${card('男湯と女湯を分けて表示','サウナや水風呂の違いが、色分けでひと目で分かります。')}
</div>
<div class="row" style="margin-top:32px">
${card('お店が自分で直せる','料金や臨時休業を登録すると、すぐに反映されます。お客様に新しい情報を届けられます。')}
${card('お店のホームページになる','写真、お知らせ、イベントカレンダーをまとめて案内できます（2年目以降は契約したお店）。')}
</div>
</section>
`);
const d=JSON.parse(fs.readFileSync(P+'/deck.json','utf8'));
if(!d.order.includes('strength')) d.order.splice(d.order.indexOf('about')+1,0,'strength');
fs.writeFileSync(P+'/deck.json',JSON.stringify(d,null,1)); console.log(d.order.join(','));
