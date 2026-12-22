const fs=require('fs'), path=require('path'); const P=path.join(__dirname,'project'); fs.mkdirSync(P+'/slides',{recursive:true});
const css=`section{background:#FAF6EE;color:#1F2A37;font-family:'Noto Sans JP',Arial,sans-serif;padding:128px}
h1{font-size:104px;line-height:1.25;margin:0}
h2{font-size:64px;line-height:1.3;margin:0 0 56px}
h3{font-size:40px;line-height:1.4;margin:0 0 16px;color:#A33A28}
p,li,td,th{font-size:34px;line-height:1.6;margin:0}
.lead{font-size:40px;margin:0 0 48px}
.note{font-size:28px;color:#4A5568;margin-top:40px}
.row{display:flex;gap:32px;align-items:stretch}
.card{flex:1;background:#FFFDF8;border:2px solid #E3D6BC;border-radius:20px;padding:40px}
.hl{border:4px solid #A33A28}
.num{font-size:64px;font-weight:700;color:#A33A28;line-height:1.3}
table{width:100%;border-collapse:collapse}
th,td{border-bottom:2px solid #E3D6BC;padding:22px 24px;text-align:left;vertical-align:top}
th{color:#A33A28}
.dark{background:#1F2A37;color:#FAF6EE}
.dark .sub{color:#E8DCC4}
.dark h3{color:#F2B8A8}
ul{margin:0;padding-left:44px}`;
const S=[
['cover',`<p class="sub" style="font-size:40px;margin:80px 0 32px">銭湯のオーナー様へ</p>
<h1>銭湯ナビ（仮）<br>掲載と管理画面のご説明</h1>
<p class="sub" style="font-size:40px;margin-top:56px">ご意見をお聞かせください</p>
<p class="sub" style="margin-top:120px;font-size:28px">2026年12月作成　※公開前の企画段階の内容です</p>`,'dark'],
['about',`<h2>銭湯を探している人に、お店を見つけてもらうサイトです</h2>
<div class="row">
<div class="card"><h3>地域から探せる</h3><p>都道府県ごとのページに銭湯が並びます。現在地に近い順にも表示します。</p></div>
<div class="card"><h3>今開いているかがわかる</h3><p>営業時間と定休日、臨時休業日をもとに「今営業中」を表示します。</p></div>
<div class="card"><h3>条件で絞れる</h3><p>サウナ、水風呂、駐車場、レンタルタオルなどで探せます。</p></div>
</div>
<p class="note">サイトはまだ公開していません。サービス名と公開日は未定です。</p>`],
['page',`<h2>お店ごとのページができます</h2>
<p class="lead">自分でホームページを作らなくても、お店の情報をまとめて案内できます。</p>
<div class="row">
<div class="card"><h3>基本の情報</h3><ul><li>店名・住所・電話</li><li>営業時間・臨時休業日</li><li>料金</li><li>設備・地図</li></ul></div>
<div class="card"><h3>お店の魅力を伝える情報</h3><ul><li>紹介文</li><li>写真（最大8枚）</li><li>お知らせ</li><li>イベントカレンダー</li></ul></div>
</div>`],
['edit',`<h2>管理画面で、ご自身で直せます</h2>
<table><tr><th style="width:420px">できること</th><th>例</th></tr>
<tr><td>営業時間・料金を直す</td><td>料金の改定、祝日の営業時間</td></tr>
<tr><td>お知らせを出す</td><td>臨時休業の理由、設備の工事</td></tr>
<tr><td>イベントを載せる</td><td>ゆず湯、しょうぶ湯、サウナの催し</td></tr>
<tr><td>設備と写真を登録する</td><td>サウナ、水風呂、駐車場、浴室の写真</td></tr></table>
<p class="note">保存すると、すぐに公開ページに反映されます。運営の承認を待つ必要はありません。</p>`],
['closure',`<h2>急なお休みも、日付を登録するだけです</h2>
<div class="row">
<div class="card"><p class="num">1</p><h3>日付を選ぶ</h3><p>管理画面を開いてすぐの画面で、休む日を選びます。</p></div>
<div class="card"><p class="num">2</p><h3>登録する</h3><p>公開ページと検索に「臨時休業」と表示されます。</p></div>
<div class="card"><p class="num">3</p><h3>理由を知らせる</h3><p>必要なら、お知らせ欄に理由を書けます。</p></div>
</div>
<p class="note">お休みの日にイベントがあるときは、管理画面でお知らせします。</p>`],
['price',`<h2>料金：公開から1年間は無料です</h2>
<div class="row">
<div class="card hl"><h3>1年目</h3><p class="num">無料</p><p>契約もカード登録もいりません。すべての機能が使えます。</p></div>
<div class="card"><h3>2年目から</h3><p class="num">月500円（税込）</p><p>申し込んでカードを登録したお店だけが契約になります。</p></div>
</div>
<p class="note">申し込んでカードを登録しない限り、請求されることはありません。契約後は、月額が毎月カードから引き落とされます。有料になる1か月以上前にお知らせします。<br>無料の1年間はサービスの公開日から数えます。月額は変更する場合があり、値上げは1か月以上前にお知らせします。<br>2年目以降、検索ページの上部に広告枠（「PR」と表示）を設ける予定です。</p>`],
['nocontract',`<h2>2年目に契約しない場合も、お店は載り続けます</h2>
<table><tr><th>内容</th><th style="width:360px">契約する</th><th style="width:360px">契約しない</th></tr>
<tr><td>店名・住所・電話・地図</td><td>載る</td><td>載る</td></tr>
<tr><td>営業時間・臨時休業日・料金・設備</td><td>載る</td><td>載る</td></tr>
<tr><td>紹介文・写真</td><td>載る</td><td>非表示</td></tr>
<tr><td>お知らせ・イベント</td><td>載る</td><td>非表示</td></tr>
<tr><td>「お店の確認前の情報です」の表示</td><td>確認後は出ない</td><td>出る</td></tr></table>
<p class="note">非表示の内容は消えず、契約すると元どおり表示されます。契約しなくても、営業時間・料金・設備などはご自身で直せます。<br>解約はいつでも申し込め、次の請求日で終了します。</p>`],
['group',`<h2>複数のお店をお持ちの場合は割引があります</h2>
<table><tr><th>契約する店舗の数</th><th>月額の割引</th></tr>
<tr><td>2〜4店舗</td><td>10％引き</td></tr>
<tr><td>5〜9店舗</td><td>15％引き</td></tr>
<tr><td>10店舗以上</td><td>20％引き</td></tr></table>
<p class="note">同じ法人などが運営するお店が対象です。請求は1通にまとめます。割引率は今の案で、変更する場合があります。</p>`],
['start',`<h2 style="margin-bottom:32px">ご利用までの流れ</h2>
<p class="lead">初期情報は運営がAIで登録するので確認と修正をお願いします。</p>
<div class="row">
<div class="card"><p class="num">1</p><h3>申請する</h3><p>「この銭湯は自分のお店です」と申請します。</p></div>
<div class="card"><p class="num">2</p><h3>本人確認</h3><p>運営が確認の書類と照らし合わせて承認します。</p></div>
<div class="card"><p class="num">3</p><h3>ログイン</h3><p>メールで届く招待から、お使いのスマホ・パソコンを登録します。登録した端末では、パスワードなしで入れます。</p></div>
<div class="card"><p class="num">4</p><h3>直す</h3><p>お店の情報を確認して、必要なところを直します。</p></div>
</div>
<p class="note">内容の確認がすむまでと、2年目以降に契約していないお店のページには「お店の確認前の情報です」と表示されます。<br>難しいパスワードを覚える必要はありません。</p>`],
['ask',`<h2 style="margin-bottom:40px">教えてください</h2>
<p class="lead" style="color:#E8DCC4">正直なご意見が、いちばん助かります。</p>
<ul><li style="font-size:40px">いま、お店の情報はどうやってお客様に知らせていますか</li>
<li style="font-size:40px">この中で、使いたい機能と、いらない機能はどれですか</li>
<li style="font-size:40px">月500円（税込）は、高いですか、安いですか</li>
<li style="font-size:40px">契約しないと写真やお知らせが出ない点は、どう思いますか</li>
<li style="font-size:40px">ご自身で入力できそうですか。手伝う人はいますか</li></ul>`,'dark']];
const notes={cover:'画面の見本（モックアップ）を一緒に見せながら説明します。',ask:'答えはその場でメモします。説得はせず、理由を聞きます。'};
for(const [id,body,cls] of S) fs.writeFileSync(P+'/slides/'+id+'.html',`<section id="${id}"${cls?' class="'+cls+'"':''}>\n${body}\n${notes[id]?'<aside>'+notes[id]+'</aside>\n':''}</section>\n`);
fs.writeFileSync(P+'/deck.css',css);
fs.writeFileSync(P+'/deck.json',JSON.stringify({v:5,createdOnFiles:{v:1,at:'2026-12-21T06:59:07Z'},lists:'css',format:{v:1,shared:['project/deck.css']},title:'銭湯ナビ オーナー様向けご説明',order:S.map(s=>s[0]),sections:{s1:{description:'サービスの紹介',start:'cover'},s2:{description:'できること',start:'page'},s3:{description:'料金',start:'price'},s4:{description:'始め方とご意見',start:'start'}},faces:{'noto-sans-jp':{family:'Noto Sans JP',href:'https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap'}},designSystems:[]},null,1));
console.log(S.map(s=>s[0]).join(','));
