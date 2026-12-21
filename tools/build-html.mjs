import fs from 'node:fs';
import path from 'node:path';

const [srcDir, outFile] = process.argv.slice(2);

const screens = [
  { id: 'Main', file: 'Main.dc.html', label: 'オーナー管理画面', kind: 'fixed', w: 1440, h: 900 },
  { id: 'Ops', file: 'Ops.dc.html', label: '運営管理画面', kind: 'fixed', w: 1440, h: 900 },
  { id: 'SearchPC', file: 'SearchPC.dc.html', label: '検索サイト（PC）', kind: 'fluid', pub: true },
  { id: 'SearchMobile', file: 'SearchMobile.dc.html', label: '検索サイト（モバイル）', kind: 'mobile', pub: true },
  { id: 'PublicPC', file: 'PublicPC.dc.html', label: '公開ページ（PC）', kind: 'fluid', pub: true },
  { id: 'PublicMobile', file: 'PublicMobile.dc.html', label: '公開ページ（モバイル）', kind: 'mobile', pub: true }
];

const RUNTIME_PRE = `
class DCLogic {
  constructor(props) { this.props = props || {}; }
  setState(p) { const patch = typeof p === 'function' ? p(this.state) : p; this.state = Object.assign({}, this.state, patch); if (this.__r) this.__r(); }
  forceUpdate() { if (this.__r) this.__r(); }
}
`;

const BOOT = `
(function () {
  var HOLE = /\\{\\{\\s*([^}]+?)\\s*\\}\\}/g, WHOLE = /^\\s*\\{\\{\\s*([^}]+?)\\s*\\}\\}\\s*$/;
  function look(path, scope) {
    if (path === 'true') return true; if (path === 'false') return false; if (path === 'null') return null;
    if (/^-?\\d+(\\.\\d+)?$/.test(path)) return Number(path);
    var cur = scope, parts = path.split('.');
    for (var i = 0; i < parts.length; i++) { if (cur == null) return undefined; cur = cur[parts[i]]; }
    return cur;
  }
  function interp(str, scope) { return str.replace(HOLE, function (_, p) { var v = look(p, scope); return v == null ? '' : String(v); }); }
  var EV = { onclick: 'onclick', onchange: 'oninput', oninput: 'oninput' };
  function build(node, scope, parent) {
    if (node.nodeType === 3) { parent.appendChild(document.createTextNode(node.nodeValue.indexOf('{{') >= 0 ? interp(node.nodeValue, scope) : node.nodeValue)); return; }
    if (node.nodeType !== 1) return;
    var tag = node.localName;
    if (tag === 'sc-if') { var m = WHOLE.exec(node.getAttribute('value') || ''); if (m && look(m[1], scope)) kids(node, scope, parent); return; }
    if (tag === 'sc-for') { loop(node, scope, parent, node.getAttribute('list'), node.getAttribute('as'), false); return; }
    if (node.hasAttribute('data-sc-for')) { loop(node, scope, parent, node.getAttribute('data-sc-for'), node.getAttribute('data-sc-as'), true); return; }
    elem(node, scope, parent);
  }
  function kids(node, scope, parent) { for (var c = node.firstChild; c; c = c.nextSibling) build(c, scope, parent); }
  function loop(node, scope, parent, listAttr, as, self) {
    var m = WHOLE.exec(listAttr || ''); var list = m ? look(m[1], scope) : null; if (!list) return;
    list.forEach(function (item, i) {
      var s = Object.assign({}, scope); s[as] = item; s.$index = i;
      if (self) elem(node, s, parent, true); else kids(node, s, parent);
    });
  }
  function elem(node, scope, parent, skipLoop) {
    var el = document.createElementNS(node.namespaceURI, node.localName);
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i], n = a.name, v = a.value;
      if (n.indexOf('hint-') === 0 || n === 'data-sc-for' || n === 'data-sc-as') continue;
      if (EV[n]) { var mm = WHOLE.exec(v); var fn = mm ? look(mm[1], scope) : null; if (typeof fn === 'function') el[EV[n]] = fn; continue; }
      var w = WHOLE.exec(v), val;
      if (w) { val = look(w[1], scope); if (val == null) continue; val = String(val); }
      else val = v.indexOf('{{') >= 0 ? interp(v, scope) : v;
      el.setAttribute(n, val);
    }
    kids(node, scope, el);
    parent.appendChild(el);
  }
  function morphKids(o, n) {
    var oc = Array.prototype.slice.call(o.childNodes), nc = Array.prototype.slice.call(n.childNodes);
    for (var i = 0; i < nc.length; i++) { if (i >= oc.length) o.appendChild(nc[i]); else morph(oc[i], nc[i]); }
    for (var j = oc.length - 1; j >= nc.length; j--) o.removeChild(oc[j]);
  }
  function morph(o, n) {
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.parentNode.replaceChild(n, o); return; }
    if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
    Array.prototype.slice.call(o.attributes).forEach(function (a) { if (!n.hasAttribute(a.name)) o.removeAttribute(a.name); });
    for (var i = 0; i < n.attributes.length; i++) { var a = n.attributes[i]; if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value); }
    o.onclick = n.onclick; o.oninput = n.oninput;
    if (o.nodeName === 'INPUT') { var nv = n.getAttribute('value') || ''; if (o.value !== nv && o.type !== 'checkbox') o.value = nv; return; }
    if (o.nodeName === 'TEXTAREA') { if (o.value !== n.value) o.value = n.value; return; }
    if (o.nodeName === 'SELECT') { return morphSelect(o, n); }
    morphKids(o, n);
  }
  function morphSelect(o, n) { var cur = o.value; morphKids(o, n); if (cur !== o.value) { o.value = cur; } }

  var inst = new Component({});
  var tpl = document.getElementById('tpl').content, mount = document.getElementById('root');
  function render() {
    var vals = inst.renderVals(), frag = document.createDocumentFragment();
    for (var c = tpl.firstChild; c; c = c.nextSibling) build(c, vals, frag);
    morphKids(mount, frag);
  }
  inst.__r = render; render();
  if (inst.componentDidMount) inst.componentDidMount();
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a'); if (!a) return;
    var m = /^([A-Za-z]+)\\.dc\\.html$/.exec(a.getAttribute('href') || '');
    if (m) { e.preventDefault(); parent.postMessage({ type: 'go', screen: m[1] }, '*'); }
  });
  window.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'accent') { inst.props.accentColor = d.value; render(); }
  });
  parent.postMessage({ type: 'ready' }, '*');
})();
`;

function buildPage(s) {
  const src = fs.readFileSync(path.join(srcDir, s.file), 'utf8');
  const title = (/<title>([\s\S]*?)<\/title>/.exec(src) || [, s.label])[1];
  let tpl = /<x-dc>([\s\S]*?)<\/x-dc>/.exec(src)[1];
  const helmet = (/<helmet>([\s\S]*?)<\/helmet>/.exec(tpl) || [, ''])[1];
  tpl = tpl.replace(/<helmet>[\s\S]*?<\/helmet>/, '');
  // <select> drops unknown tags in the HTML parser: turn the option loop into an attribute form
  tpl = tpl.replace(/<sc-for list="(\{\{[^}]+\}\})" as="(\w+)"[^>]*>\s*<option /g, '<option data-sc-for="$1" data-sc-as="$2" ')
           .replace(/<\/option>\s*<\/sc-for>/g, '</option>');
  const script = /<script type="text\/x-dc" data-dc-script[^>]*>([\s\S]*?)<\/script>/.exec(src)[1];
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${title}</title>${helmet}</head><body><div id="root"></div><template id="tpl">${tpl}</template><script>${RUNTIME_PRE}</script><script>${script}</script><script>${BOOT}</script></body></html>`;
}

const pages = {};
for (const s of screens) pages[s.id] = buildPage(s);
const safe = o => JSON.stringify(o).replace(/<\//g, '<\\/').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const shell = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>銭湯ナビ イベント機能・グループ割引 モックアップ</title>
<link href="https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{background:#EFE5D2;color:#221F1A;font-family:'Zen Kaku Gothic New',sans-serif;display:flex;flex-direction:column}
header{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;padding:6px 16px;background:#221F1A;color:#F7F1E6;min-height:56px}
.brand{font-family:'Shippori Mincho',serif;font-weight:700;font-size:18px;white-space:nowrap}
nav{display:flex;flex-wrap:wrap;gap:4px}
nav button{min-height:44px;padding:0 14px;border:0;border-radius:8px;background:transparent;color:#F7F1E6;font:inherit;font-size:14px;font-weight:500;cursor:pointer}
nav button[aria-current="true"]{background:#4A4438;font-weight:700;box-shadow:inset 0 -3px 0 #E66B5B}
nav button:hover{background:#3A352C}
.theme{margin-left:auto;display:none;align-items:center;gap:8px;font-size:13px}
.theme.on{display:flex}
.theme button{width:32px;height:32px;border-radius:50%;border:2px solid #F7F1E6;cursor:pointer;padding:0}
.theme button[aria-pressed="true"]{outline:3px solid #FFFFFF;outline-offset:2px}
main{flex:1;min-height:0;position:relative;overflow:auto}
.frame{display:none;border:0;background:#F7F1E6}
.frame.on{display:block}
.fluid{width:100%;height:100%}
.mobile{width:430px;max-width:100%;height:calc(100% - 32px);margin:16px auto;border:8px solid #221F1A;border-radius:28px;background:#F7F1E6}
.fixwrap{position:relative;margin:0 auto;overflow:hidden}
.fixwrap iframe{position:absolute;left:0;top:0;width:1440px;height:900px;transform-origin:0 0}
</style>
</head>
<body>
<header>
  <div class="brand">銭湯ナビ モックアップ</div>
  <nav id="nav" aria-label="画面の切り替え"></nav>
  <div class="theme" id="theme"><span>メインカラー</span></div>
</header>
<main id="main"></main>
<script>
var SCREENS = ${safe(screens)};
var PAGES = ${safe(pages)};
var COLORS = [['湯あがりべに', '#E66B5B'], ['富士あお', '#2B72A1'], ['ヒノキいろ', '#D8C09D']];
var accent = COLORS[0][1], current = 'Main';
var nav = document.getElementById('nav'), main = document.getElementById('main'), theme = document.getElementById('theme');
var frames = {}, wraps = {}, btns = {};

SCREENS.forEach(function (s) {
  var b = document.createElement('button'); b.textContent = s.label; b.onclick = function () { show(s.id); }; nav.appendChild(b); btns[s.id] = b;
  var f = document.createElement('iframe'); f.className = 'frame'; f.title = s.label; f.srcdoc = PAGES[s.id];
  if (s.kind === 'fixed') {
    var w = document.createElement('div'); w.className = 'fixwrap'; w.style.display = 'none'; w.appendChild(f); main.appendChild(w); wraps[s.id] = w; f.className = 'frame on';
  } else { f.className += s.kind === 'mobile' ? ' mobile' : ' fluid'; main.appendChild(f); }
  frames[s.id] = f;
});
COLORS.forEach(function (c) {
  var b = document.createElement('button'); b.style.background = c[1]; b.setAttribute('aria-label', c[0]); b.title = c[0];
  b.onclick = function () { accent = c[1]; sync(); pushAccent(); }; theme.appendChild(b);
});
function sync() { Array.prototype.forEach.call(theme.querySelectorAll('button'), function (b, i) { b.setAttribute('aria-pressed', String(COLORS[i][1] === accent)); }); }
function pushAccent() { SCREENS.forEach(function (s) { if (s.pub && frames[s.id].contentWindow) frames[s.id].contentWindow.postMessage({ type: 'accent', value: accent }, '*'); }); }
var facState = null;
function pushFac() { if (!facState) return; SCREENS.forEach(function (s) { if (frames[s.id].contentWindow) frames[s.id].contentWindow.postMessage({ type: 'fac', v: facState }, '*'); }); }
function layout() {
  var s = SCREENS.filter(function (x) { return x.id === current; })[0];
  if (s.kind !== 'fixed') return;
  var sc = Math.min(1, main.clientWidth / s.w, main.clientHeight / s.h);
  var w = wraps[current]; w.style.width = Math.round(s.w * sc) + 'px'; w.style.height = Math.round(s.h * sc) + 'px';
  frames[current].style.transform = 'scale(' + sc + ')';
}
function show(id) {
  current = id;
  SCREENS.forEach(function (s) {
    var on = s.id === id; btns[s.id].setAttribute('aria-current', String(on));
    if (s.kind === 'fixed') wraps[s.id].style.display = on ? 'block' : 'none'; else frames[s.id].classList.toggle('on', on);
  });
  var s = SCREENS.filter(function (x) { return x.id === id; })[0];
  theme.classList.toggle('on', !!s.pub); layout(); history.replaceState(null, '', '#' + id);
}
window.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type === 'go' && frames[d.screen]) show(d.screen);
  if (d.type === 'ready') { pushAccent(); pushFac(); }
  if (d.type === 'log' || d.type === 'opsPatch') SCREENS.forEach(function (s) { var w = frames[s.id].contentWindow; if (w && w !== e.source) w.postMessage(d, '*'); });
  if (d.type === 'fac') { facState = Object.assign({}, facState, d.v); pushFac(); }
});
window.addEventListener('resize', layout);
sync();
var h = location.hash.slice(1); show(frames[h] ? h : 'Main');
</script>
</body>
</html>
`;
fs.writeFileSync(outFile, shell);
console.log('wrote', outFile, shell.length);
