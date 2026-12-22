// ブラウザで動くスクリプト。位置情報は端末内だけで使い、サーバーへは送らない。
import { PREF_GEO } from '../lib/prefectures';

const GEO = 'navigator.geolocation';
const OPTIONS = '{ timeout: 4000, maximumAge: 600000 }';

/** `/`：現在地から最も近い都道府県のページへ移る。取れなければ全国の一覧を見せる */
export const LOCATE_SCRIPT = `(function () {
  var P = ${JSON.stringify(PREF_GEO)};
  var wait = document.getElementById('wait'), list = document.getElementById('list'), msg = document.getElementById('guess');
  var chosen = false;
  function show(text) { wait.hidden = true; list.hidden = false; if (text) msg.textContent = text; }
  function fail() { if (!chosen) show('現在地を取得できませんでした。都道府県を選んでください'); }
  function ok(pos) {
    if (chosen) return;
    var la = pos.coords.latitude, lo = pos.coords.longitude, k = Math.cos(la * Math.PI / 180), best = '', bd = Infinity;
    P.forEach(function (p) {
      var d = Math.pow(p[1] - la, 2) + Math.pow((p[2] - lo) * k, 2);
      if (d < bd) { bd = d; best = p[0]; }
    });
    location.replace('/' + best);
  }
  wait.hidden = false; list.hidden = true;
  document.getElementById('choose').addEventListener('click', function () { chosen = true; show(''); });
  if (!${GEO}) return fail();
  ${GEO}.getCurrentPosition(ok, fail, ${OPTIONS});
})();`;

/** `/{都道府県}`：絞り込み・区分・並び替えと、現在地からの距離 */
export const LIST_SCRIPT = `(function () {
  var box = document.getElementById('cards');
  if (!box) return;
  var cards = Array.prototype.slice.call(box.children);
  var origin = [Number(box.dataset.lat), Number(box.dataset.lng)], here = false;
  var state = { kind: 'all', sort: 'near', on: { open: true } };
  var $ = function (id) { return document.getElementById(id); };
  var all = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  function km(c) {
    var k = Math.cos(origin[0] * Math.PI / 180);
    return Math.hypot((c.dataset.lat - origin[0]) * 111, (c.dataset.lng - origin[1]) * 111 * k);
  }
  var order = {
    near: function (a, b) { return km(a) - km(b); },
    rec: function (a, b) { return b.dataset.open - a.dataset.open || km(a) - km(b); },
    price: function (a, b) { return a.dataset.price - b.dataset.price || km(a) - km(b); },
    late: function (a, b) { return b.dataset.close - a.dataset.close || km(a) - km(b); }
  };
  function render() {
    var count = 0;
    cards.slice().sort(order[state.sort]).forEach(function (c) {
      var ok = (state.kind === 'all' || c.dataset.kind === state.kind) &&
        Object.keys(state.on).every(function (f) { return !state.on[f] || c.dataset[f] === '1'; });
      c.hidden = !ok;
      if (ok) count++;
      var d = km(c);
      c.querySelector('.dist').textContent = (here ? '現在地から約' : '県の中心から約') + (d < 10 ? d.toFixed(1) : Math.round(d)) + 'km';
      box.appendChild(c);
    });
    $('count').textContent = count;
    $('empty').hidden = count !== 0;
    var kind = state.kind === 'super' ? 'スーパー銭湯' : state.kind === 'sento' ? '銭湯' : '銭湯・スーパー銭湯';
    $('title').textContent = (state.on.open ? '今営業中の' : '') + kind + (state.on.open ? '' : '一覧');
    $('origin').textContent = here ? '距離は、現在地からの直線距離です。' : '位置情報が使えないため、距離は県の中心からの直線距離の目安です。';
    all('[data-filter]').forEach(function (b) { b.setAttribute('aria-pressed', String(!!state.on[b.dataset.filter])); });
    all('[data-kind-pick]').forEach(function (b) { b.setAttribute('aria-pressed', String(state.kind === b.dataset.kindPick)); });
    all('[data-sort]').forEach(function (b) { b.setAttribute('aria-pressed', String(state.sort === b.dataset.sort)); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button');
    if (!b) return;
    var d = b.dataset;
    if (d.filter) state.on[d.filter] = !state.on[d.filter];
    else if (d.kindPick) state.kind = d.kindPick;
    else if (d.sort) state.sort = d.sort;
    else if (b.id === 'clear') { state.on = {}; state.kind = 'all'; }
    else return;
    render();
  });
  document.documentElement.classList.add('js');
  render();
  var msg = $('guess');
  function fail() { msg.textContent = '現在地を取得できませんでした'; }
  if (!${GEO}) return fail();
  msg.textContent = '現在地を確認中…';
  ${GEO}.getCurrentPosition(function (pos) {
    origin = [pos.coords.latitude, pos.coords.longitude]; here = true;
    msg.textContent = '現在地から近い順に表示できます';
    render();
  }, fail, ${OPTIONS});
})();`;

/** モバイルのPRバナー：約4秒ごとに横へ送り、ドットで切り替える。押したあとは約8秒止める。閉じるとそのページでは出さない */
export const PR_SCRIPT = `(function () {
  var box = document.getElementById('pr-banner');
  if (!box) return;
  var track = box.querySelector('.slides'), dots = Array.prototype.slice.call(box.querySelectorAll('.dots button'));
  var n = dots.length, i = 0, pause = 0;
  function go(k) { i = k; track.style.transform = 'translateX(-' + (100 * i) + '%)'; dots.forEach(function (d, j) { if (j === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); }); }
  dots.forEach(function (d, k) { d.addEventListener('click', function () { go(k); pause = Date.now() + 8000; }); });
  if (n > 1) setInterval(function () { if (Date.now() > pause) go((i + 1) % n); }, 4000);
  box.querySelector('.close').addEventListener('click', function () { box.hidden = true; document.body.classList.remove('has-pr'); });
  go(0);
})();`;
