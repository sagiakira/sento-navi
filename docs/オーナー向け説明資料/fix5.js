const fs=require('fs'); const P=__dirname+'/project/';
const sub=(f,a,b)=>{let s=fs.readFileSync(P+f,'utf8'); if(s.split(a).length!==2) throw new Error(f+': '+a.slice(0,30)); fs.writeFileSync(P+f,s.replace(a,()=>b));};
// 1 確認前の表示の消し方
sub('slides/start.html','<p class="lead">初期情報','<p class="lead" style="margin-bottom:28px">初期情報');
sub('slides/start.html','<p class="note">','<p class="note" style="font-size:30px;margin-top:28px">');
sub('slides/start.html','表示されます。<br>','表示されます。<br>直すところがなくても、管理画面で「内容に間違いはありません」を押すと確認済みになります。<br>');
// 4 料金を2枚に分ける
const s=fs.readFileSync(P+'slides/price.html','utf8');
fs.writeFileSync(P+'slides/price.html',s.replace(/<p class="note">[\s\S]*?<\/p>\n<\/section>/,'<p class="lead" style="margin:48px 0 0">申し込んでカードを登録しない限り、請求されることはありません。</p>\n</section>'));
fs.writeFileSync(P+'slides/pricenote.html',`<section id="pricenote">
<h2>お支払いと料金の変更について</h2>
<table><tr><th style="width:420px">項目</th><th>内容</th></tr>
<tr><td>お支払い</td><td>契約後は、月額が毎月カードから引き落とされます。</td></tr>
<tr><td>有料になるとき</td><td>1か月以上前にお知らせします。</td></tr>
<tr><td>無料の1年間</td><td>サービスの公開日から数えます。</td></tr>
<tr><td>月額の変更</td><td>変更する場合があります。値上げは1か月以上前にお知らせします。</td></tr>
<tr><td>広告枠</td><td>2年目以降、検索ページの上部に広告枠（「PR」と表示）を設ける予定です。</td></tr></table>
</section>
`);
// 5 臨時休業
sub('slides/closure.html','お知らせ欄に理由を書けます。','お知らせ欄に理由を書けます（2年目以降は契約したお店）。');
// 3 連絡先
sub('slides/ask.html','</ul>','</ul>\n<div style="margin-top:56px;border:2px solid #E8DCC4;border-radius:16px;padding:28px 40px"><h3>お問い合わせ先</h3><p>お名前：＿＿＿＿＿＿＿＿　　電話番号：＿＿＿＿＿＿＿＿＿＿</p><p>メール：＿＿＿＿＿＿＿＿＿＿＿＿＿＿</p></div>');
const d=JSON.parse(fs.readFileSync(P+'deck.json','utf8')); if(!d.order.includes('pricenote')) d.order.splice(d.order.indexOf('price')+1,0,'pricenote'); fs.writeFileSync(P+'deck.json',JSON.stringify(d,null,1)); console.log(d.order.length);
