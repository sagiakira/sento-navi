const fs=require('fs'); const h=fs.readFileSync(__dirname+'/../../mockup/銭湯ナビ_イベント機能モックアップ.html','utf8'); const out=__dirname+'/';
function run(i,w,kind){
 var f=document.querySelectorAll('iframe')[i]; if(kind==='search'){ f.contentWindow.navigator.geolocation.getCurrentPosition=function(ok){ok({coords:{latitude:35.4437,longitude:139.6380,accuracy:10}});}; } document.querySelectorAll('nav button')[i].click();
 setTimeout(function(){ var doc=f.contentDocument, root=doc.getElementById('root');
  var all=function(){return Array.prototype.slice.call(root.querySelectorAll('*'));};
  var smallest=function(words){return all().filter(function(e){return words.every(function(x){return e.textContent.indexOf(x)>=0;});}).pop();};
  var innermost=function(words){var m=all().filter(function(e){return words.every(function(x){return e.textContent.indexOf(x)>=0;});}); m.sort(function(a,b){return a.textContent.length-b.textContent.length;}); return m[0];};
  if(kind==='public'||kind==='pc'){ var bar=innermost(['モックアップ用','竹の湯']); if(bar) bar.remove(); var demo=innermost(['デモ','24:00']); if(demo) demo.remove(); }
  if(kind==='search'){ var demo=innermost(['デモ','24:00']); if(demo) demo.remove(); var loc=innermost(['表示しています','他の都道府県を選ぶ']); if(loc) loc.remove(); var flt=innermost(['絞り込み','並び替え','公営施設']); if(flt) flt.remove(); }
  if(kind==='dash'){ all().forEach(function(e){ e.childNodes.forEach(function(n){ if(n.nodeType===3 && n.nodeValue.indexOf('2027年11月30日まで無料です')>=0) n.nodeValue=n.nodeValue.replace('2027年11月30日まで無料です','公開から1年間は無料です'); }); }); }
  Array.prototype.forEach.call(doc.querySelectorAll('style,link[rel=stylesheet]'),function(n){document.head.appendChild(document.importNode(n,true));});
  var box=document.createElement('div'); box.style.cssText='width:'+w+'px;overflow:hidden'; box.appendChild(document.importNode(root,true));
  document.body.innerHTML=''; document.body.style.cssText='margin:0;padding:0;background:#F7F1E6;min-width:0'; document.body.appendChild(box);
 },3000);
}
for(const [k,i,w] of [['dash',0,1500],['search',3,390],['public',5,390],['pc',4,1280]]){
 const at=h.lastIndexOf('</body>'); fs.writeFileSync(out+k+'.html',h.slice(0,at)+`<script>setTimeout(function(){(${run})(${i},${w},'${k}')},6000);</script>`+h.slice(at));
}
