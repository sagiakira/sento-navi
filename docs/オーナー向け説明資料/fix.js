const fs=require('fs');
const ids={'2b22772ce367482d5425ac7517fcb88b':'6527ebc7c5b86a6e731fc402ed49f7a2','6fa5a39ed0075dbf0cfe0c9cf6ebaf54':'a35ff5fe2f2c780cbf96db085a9d4934','d86c3f114db6c9fea0bac3752ec0bad9':'f0144ef992d79ddfc840f5552790f717','9a5de4fd6a293d1e6586faff22ad3bee':'45ae2f9ab26dea800f5fa483eca4605d'};
const sub=(f,pairs)=>{let s=fs.readFileSync(f,'utf8'); for(const [a,b] of pairs){ if(!s.includes(a)) throw new Error(f+': '+a.slice(0,40)); s=s.split(a).join(b);} fs.writeFileSync(f,s);};
const idp=Object.entries(ids);
sub('preview.js',idp); 
sub('add-shots.js',idp.concat([["img('search',405,680,","img('search',344,680,"],["img('public',323,620,","img('public',333,620,"],["img('dash',1058,680,","img('dash',1056,660,"],['今いる場所の近くの銭湯や、サウナ・駐車場などの条件で絞って探せます。','近い順に銭湯が並びます。サウナや駐車場などの条件で絞ることもできます。']]));
const price=[['自動で請求することはありません。有料になる1か月以上前にお知らせします。','申し込んでカードを登録しない限り、請求されることはありません。契約後は、月額が毎月カードから引き落とされます。有料になる1か月以上前にお知らせします。'],['値上げは1か月以上前にお知らせします。','値上げは1か月以上前にお知らせします。<br>2年目以降、検索ページの上部に広告枠（「PR」と表示）を設ける予定です。']];
const noc=[['非表示になった内容は消えません。契約すると元どおり表示されます。解約はいつでも申し込めます。','非表示の内容は消えず、契約すると元どおり表示されます。契約しなくても、営業時間・料金・設備などはご自身で直せます。<br>解約はいつでも申し込め、次の請求日で終了します。']];
for(const [id,p] of [['price',price],['nocontract',noc]]){ sub('project/slides/'+id+'.html',p); sub('make.js',p); }
