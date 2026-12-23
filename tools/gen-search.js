const fs = require('fs');
const dir = process.argv[2];

const LOGIC = String.raw`
class Component extends DCLogic {
  state = { v: this.defaults(), date: '2026-12-18', tmin: 1080, page: 'pref', pref: '', city: '', q: '', sel: '', guess: '現在地を確認中…', sort: 'near', kind: 'all', pos: null, f: { open: true, sauna: false, cold: false, outdoor: false, parking: false, towel: false, late: false, pub: false } };
    defaults() {
    return { name: '梅の湯', addr: '神奈川県横浜市中区日ノ出町3-12-8', tel: '045-231-XXXX', wd_a: '520', wd_m: '200', wd_k: '80', we_a: '550', we_m: '220', we_k: '90', ss_a: '600', ss_m: '250', ss_k: '100', ss_name: '冬至ゆず湯・年末年始', ss_range: '12/22、12/29〜1/3',
      hwd: '15:00〜24:00', hwe: '14:00〜24:00', hmode: '曜日どおり', htime: '', hdmode: '平日・土日祝でまとめる', hd0: '休み', hd1: '15:00〜24:00', hd2: '15:00〜24:00', hd3: '15:00〜24:00', hd4: '15:00〜24:00', hd5: '14:00〜24:00', hd6: '14:00〜24:00', closed: '月曜日',
      tags: ['電気風呂', 'ジェットバス', '薬湯', '露天風呂'], onsen: false, onsenName: '',
      hot_m: true, hot_f: true, hot_t_m: '90', hot_t_f: '90', hot_c_m: '8', hot_c_f: '8', hot_p_m: '300', hot_p_f: '300',
      low_m: true, low_f: false, low_t_m: '60', low_t_f: '', low_c_m: '6', low_c_f: '', low_p_m: '0', low_p_f: '',
      mist_m: false, mist_f: true, mist_t_m: '', mist_t_f: '45', mist_c_m: '', mist_c_f: '5', mist_p_m: '', mist_p_f: '0',
      loyly: true, loylyAt: '土日 15時〜',
      cold_m: true, cold_f: true, cold_t_m: '17', cold_t_f: '17', source: '天然地下水',
      svcCut: true, svcCut_p: '1500', svcNail: false, svcNail_p: '500', svcMassage: true, svcMassage_p: '3000',
      rest: true, restType: '座敷', chair: '6', food: false, vend: true, massage: false, tv: true, laundry: false,
      pk_has: true, pk_n: '12', pk_fee: '無料', roof: '一部あり', bike: true, station: '日ノ出町駅', walk: '5',
      towel: true, towelFee: '100', tempClosed: [], shampoo: true, dryer: '無料', locker: '100円リターン式', baby: true,
      wheel: false, wheelNote: '入口に段差あり', stroller: true, tattoo: '要相談', foreign: false,
      photos: [{ id: 1, name: '外観', c: '#D9C3A5' }, { id: 2, name: '浴室', c: '#B9D3CE' }, { id: 3, name: 'サウナ室', c: '#E3B5A9' }], card: true, pay: ['PayPay', 'Suica'], ticket: true, discount: 'ふれあい入浴デー（毎月26日）' };
  }
  shift(n) { const p = this.state.date.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2] + n), z = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
  wireFac() {
    if (this._w) return; this._w = true;
    this._t = setInterval(() => { if (!document.hidden && Date.now() >= (this._pz || 0)) this.setState({ bi: ((this.state.bi || 0) + 1) % 60 }); }, 4000);
    const apply = v => this.setState({ v: Object.assign({}, this.state.v, v) });
    window.addEventListener('message', e => { const d = e.data || {}; if (d.type === 'fac' && d.v) apply(d.v); });
    try { const bc = new BroadcastChannel('sento-fac'); bc.onmessage = e => { if (e.data) apply(e.data); }; } catch (x) {}
    try { const s = localStorage.getItem('sento-fac'); if (s) setTimeout(() => apply(JSON.parse(s)), 0); } catch (x) {}
  }
  day() {
    const HOL = {"2026-01-01":"元日","2026-01-12":"成人の日","2026-02-11":"建国記念の日","2026-02-23":"天皇誕生日","2026-03-20":"春分の日","2026-04-29":"昭和の日","2026-05-03":"憲法記念日","2026-05-04":"みどりの日","2026-05-05":"こどもの日","2026-05-06":"振替休日","2026-07-20":"海の日","2026-08-11":"山の日","2026-09-21":"敬老の日","2026-09-22":"国民の休日","2026-09-23":"秋分の日","2026-10-12":"スポーツの日","2026-11-03":"文化の日","2026-11-23":"勤労感謝の日","2027-01-01":"元日","2027-01-11":"成人の日","2027-02-11":"建国記念の日","2027-02-23":"天皇誕生日","2027-03-21":"春分の日","2027-03-22":"振替休日","2027-04-29":"昭和の日","2027-05-03":"憲法記念日","2027-05-04":"みどりの日","2027-05-05":"こどもの日","2027-07-19":"海の日","2027-08-11":"山の日","2027-09-20":"敬老の日","2027-09-23":"秋分の日","2027-10-11":"スポーツの日","2027-11-03":"文化の日","2027-11-23":"勤労感謝の日"};
    const dt = this.state.date.split('-').map(Number), jd = new Date(dt[0], dt[1] - 1, dt[2]), holName = HOL[this.state.date] || '';
    return { dow: (jd.getDay() + 6) % 7, hol: !!holName, holName, m: dt[1], d: dt[2], tmin: this.state.tmin };
  }
  shift(n) { const p = this.state.date.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2] + n), z = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
  umeFrom(v) {
    const di = this.day(), dow = di.dow, hol = di.hol, tmin = di.tmin, wd = dow < 5 && !hol, DN = ['月', '火', '水', '木', '金', '土', '日'], cz = v.closed || '';
    const hh = v.hmode === '休み' ? '休み' : (v.hmode === '時間を指定' ? (v.htime || '').trim() : ''), hhTime = /\d{1,2}:\d{2}/.test(hh), holOpen = hol && hhTime, holClosed = hol && !!hh && !hhTime && hh.includes('休');
    const perDay = v.hdmode === '曜日ごとに設定', hmDay = perDay ? (v['hd' + dow] || '').trim() : '', dayRest = perDay && !holOpen && !/\d{1,2}:\d{2}/.test(hmDay) && (hmDay === '' || hmDay.includes('休'));
    const hm = holOpen ? hh : (perDay ? hmDay : ((wd ? v.hwd : v.hwe) || ''));
    const r = /(\d{1,2}):(\d{2})\s*[〜~-]\s*(\d{1,2}):(\d{2})/.exec(hm);
    const temp = (v.tempClosed || []).includes(this.state.date), closed = temp || holClosed || dayRest || (!holOpen && !cz.includes('なし') && cz.includes(DN[dow])) || !r;
    let oh = 15, ch = 24, outside = false;
    if (r) { const s = +r[1] * 60 + +r[2]; let e = +r[3] * 60 + +r[4]; if (e <= s) e += 1440; oh = +r[1]; ch = Math.ceil(e / 60); outside = !(tmin >= s && tmin < e); }
    return { shut: !!v.shut, kind: v.category === 'スーパー銭湯' ? 'super' : 'sento', name: v.name || '梅の湯', sauna: ['hot', 'low', 'mist'].some(k => v[k + '_m'] || v[k + '_f']), cold: !!(v.cold_m || v.cold_f), outdoor: (v.tags || []).includes('露天風呂'), parking: !!v.pk_has, towel: !!v.towel,
      price: Number(wd ? v.wd_a : v.we_a) || 0, walk: Number(v.walk) || 5, oh, ch, closed, temp, outside, hrs: hm };
  }
  showUme() {
    if (this._su) return; this._su = true;
    document.addEventListener('click', e => {
      const a = e.target.closest && e.target.closest('a'); if (!a || !/^Public/.test(a.getAttribute('href') || '')) return;
      const v = { show: { id: 'umenoyu', n: Date.now() } };
      try { window.parent.postMessage({ type: 'fac', v }, '*'); } catch (x) {}
      try { const bc = new BroadcastChannel('sento-fac'); bc.postMessage(v); bc.close(); } catch (x) {}
    }, true);
  }
  locate(force) {
    this.showUme();
    // 画面に表示されるまで位置情報は要求しない（裏で読み込まれた検索画面がダイアログを出さないように）
    if (!force && !window.innerWidth) { if (!this._wait) this._wait = setInterval(() => { if (window.innerWidth) { clearInterval(this._wait); this._wait = null; this.locate(); } }, 300); return; }
    if (this._loc && !force) return; this._loc = true;
    const C = {"北海道":[43.06,141.35],"青森県":[40.82,140.74],"岩手県":[39.7,141.15],"宮城県":[38.27,140.87],"秋田県":[39.72,140.1],"山形県":[38.24,140.36],"福島県":[37.75,140.47],"茨城県":[36.34,140.45],"栃木県":[36.57,139.88],"群馬県":[36.39,139.06],"埼玉県":[35.86,139.65],"千葉県":[35.61,140.12],"東京都":[35.69,139.69],"神奈川県":[35.45,139.64],"新潟県":[37.9,139.02],"富山県":[36.7,137.21],"石川県":[36.59,136.63],"福井県":[36.07,136.22],"山梨県":[35.66,138.57],"長野県":[36.65,138.18],"岐阜県":[35.39,136.72],"静岡県":[34.98,138.38],"愛知県":[35.18,136.91],"三重県":[34.73,136.51],"滋賀県":[35,135.87],"京都府":[35.02,135.76],"大阪府":[34.69,135.52],"兵庫県":[34.69,135.18],"奈良県":[34.69,135.83],"和歌山県":[34.23,135.17],"鳥取県":[35.5,134.24],"島根県":[35.47,133.05],"岡山県":[34.66,133.93],"広島県":[34.4,132.46],"山口県":[34.19,131.47],"徳島県":[34.07,134.56],"香川県":[34.34,134.04],"愛媛県":[33.84,132.77],"高知県":[33.56,133.53],"福岡県":[33.61,130.42],"佐賀県":[33.25,130.3],"長崎県":[32.74,129.87],"熊本県":[32.79,130.74],"大分県":[33.24,131.61],"宮崎県":[31.91,131.42],"鹿児島県":[31.56,130.56],"沖縄県":[26.21,127.68]};
    const land = (p, g, pos) => { const st = this.state; if (force || (!this._nav && st.page === 'pref')) { this._nav = false; this.setState({ sel: p, pref: p, page: 'pref', city: '', guess: g, pos: pos || null }); } else this.setState({ sel: p, guess: g, pos: pos || null }); };
    this._C = C;
    const fb = () => { const st = this.state; if (st.sel) return land(st.sel, '現在地を取得できなかったため、前回の' + st.sel + 'を表示しています'); const g = '現在地を取得できませんでした。都道府県を選んでください'; if (force || (!this._nav && st.page === 'pref')) { this._nav = false; this.setState({ page: 'top', pref: '', city: '', guess: g, pos: null }); } else this.setState({ guess: g, pos: null }); };
    const ok = pos => { let best = '', bd = 1e9; const la = pos.coords.latitude, lo = pos.coords.longitude, k = Math.cos(la * Math.PI / 180);
      Object.keys(C).forEach(n => { const d = Math.pow(C[n][0] - la, 2) + Math.pow((C[n][1] - lo) * k, 2); if (d < bd) { bd = d; best = n; } });
      land(best, '現在地から推測：' + best, { la, lo }); };
    try {
      if (!navigator.geolocation) return fb();
      navigator.geolocation.getCurrentPosition(ok, fb, { timeout: 4000, maximumAge: 600000 });
    } catch (e) { fb(); }
  }
  regions() {
    return [
      ['北海道・東北', ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県']],
      ['関東', ['茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県']],
      ['中部', ['新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県']],
      ['近畿', ['三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県']],
      ['中国・四国', ['鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県']],
      ['九州・沖縄', ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県']]
    ];
  }
  live() {
    const shut = this.state.v && this.state.v.shut ? 1 : 0; // 閉店した店舗は数に含めない
    return {
      '神奈川県': { n: 54 - shut, cities: [['横浜市', 6 - shut], ['川崎市', 6], ['横須賀市', 6], ['相模原市', 6], ['藤沢市', 6], ['小田原市', 6], ['平塚市', 6], ['鎌倉市', 6], ['茅ヶ崎市', 6]] }
    };
  }
  CC() { return {'横浜市':[35.44,139.64],'川崎市':[35.53,139.70],'横須賀市':[35.28,139.67],'相模原市':[35.57,139.37],'藤沢市':[35.34,139.49],'小田原市':[35.26,139.16],'平塚市':[35.33,139.35],'鎌倉市':[35.32,139.55],'茅ヶ崎市':[35.33,139.40]}; }
  origin() { const p = this.state.pos, c = (this._C || {})[this.state.pref]; return p ? [p.la, p.lo] : (c || [35.45, 139.64]); }
  km(la, lo) { const o = this.origin(), k = Math.cos(o[0] * Math.PI / 180), dy = (la - o[0]) * 111, dx = (lo - o[1]) * 111 * k; return Math.sqrt(dx * dx + dy * dy); }
  prefSentos(pref) { const lv = this.live()[pref]; return lv ? lv.cities.reduce((a, c) => a.concat(this.sentos(pref, c[0])), []) : []; }
  sentos(pref, city) {
    const NM = ['松の湯', '鶴の湯', '宝湯', '富士見湯', '日の出湯', '寿湯', '萩の湯', '白山湯', '千代の湯', '大黒湯', '稲荷湯', '桜湯'];
    let seed = 0; (pref + city).split('').forEach(c => { seed += c.charCodeAt(0); });
    const SNM = ['極楽の湯', '天空の湯', '森の湯', 'ゆらり', '湯楽の里', '華の湯'];
    const out = [];
    for (let i = 0; i < 6; i++) {
      const h = seed * 31 + i * 17, ume = pref === '神奈川県' && city === '横浜市' && i === 0, sup = !ume && (h % 5 === 2);
      const oh = ume ? 15 : sup ? 10 : 14 + (h % 3), ch = ume ? 24 : sup ? 25 : 24 + ((h >> 1) % 3);
      out.push({
        id: pref + city + i, name: ume ? '梅の湯' : sup ? SNM[(seed + i) % 6] : NM[(seed + i * 5) % 12], pref, city, kind: sup ? 'super' : 'sento',
        sauna: ume || sup || h % 3 !== 0, cold: ume || sup || h % 4 !== 1, outdoor: ume || sup || h % 5 === 0 || h % 7 === 0, parking: ume || sup || h % 2 === 0, towel: ume || sup || h % 3 !== 1,
        pub: !ume && !sup && h % 11 === 0, oh, ch, price: ume ? 520 : sup ? 800 + (h % 4) * 50 : 500 + (h % 3) * 20 + 20, walk: ume ? 5 : 2 + (h % 9), lat: ume ? 35.444 : ((this.CC()[city] || [35.45])[0] + (((h % 21) - 10) / 10) * 0.03), lng: ume ? 139.628 : ((this.CC()[city] || [0, 139.64])[1] + ((((h >> 2) % 21) - 10) / 10) * 0.03), closed: !ume && !sup && h % 7 === this.day().dow
      });
    }
    out.forEach(o => { o.km = this.km(o.lat, o.lng); if (o.name === '梅の湯' && o.id.endsWith('0') && o.city === '横浜市') Object.assign(o, this.umeFrom(this.state.v)); if (!o.hrs) o.outside = !(this.state.tmin >= o.oh * 60 && this.state.tmin < o.ch * 60); o.live = !o.closed && !o.outside; });
    return out.filter(o => !o.shut);
  }
  view(it) {
    const hrs = it.temp ? '臨時休業' : it.closed ? '本日定休日' : it.hrs ? it.hrs : it.oh + ':00〜' + it.ch + ':00';
    const tags = [];
    if (it.sauna) tags.push('サウナ'); if (it.cold) tags.push('水風呂'); if (it.outdoor) tags.push('露天風呂'); if (it.parking) tags.push('駐車場'); if (it.towel) tags.push('レンタルタオル'); if (it.ch >= 25) tags.push('深夜営業'); if (it.pub) tags.push('公営');
    const dist = it.km == null ? '' : (this.state.pos ? '現在地から約' : '県の中心から約') + (it.km < 10 ? it.km.toFixed(1) : Math.round(it.km)) + 'km';
    return { dist, isSuper: it.kind === 'super', id: it.id, name: it.name, area: it.pref + it.city + '・駅から徒歩' + it.walk + '分', hours: hrs, price: '大人 ' + it.price + '円', tags: tags.slice(0, 7).map(t => ({ t })), open: it.live,
      openStyle: (it.closed || it.outside) ? 'padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;background:#CBB98F;color:#221F1A' : 'padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;background:var(--accent);color:var(--accent-ink)',
      openLabel: it.temp ? '臨時休業' : it.closed ? '本日定休日' : (it.outside ? '営業時間外' : '今営業中') };
  }
  go(page, pref, city) { return () => { this._nav = true; this.setState({ page, pref: pref || '', city: city || '', bc: false }); }; }
  renderVals() {
    this.wireFac(); this.locate(); const s = this.state, L = this.live(), accent = this.props.accentColor ?? '#E66B5B', accentInk = accent === '#2B72A1' ? '#FFFFFF' : '#2B1B12';
    const chip = on => 'min-height:40px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:700;border:1px solid ' + (on ? '#221F1A' : '#CBB98F') + ';background:' + (on ? '#221F1A' : '#FFFFFF') + ';color:' + (on ? '#FFF7EF' : '#221F1A');
    const q = s.q.trim();
    // top
    const regions = this.regions().map(r => ({ name: r[0], prefs: r[1].filter(p => !q || p.includes(q)).map(p => {
      const lv = L[p];
      return { name: p, sub: lv ? lv.n + '軒' : '準備中', aria: p + (lv ? 'の銭湯一覧へ' : '（準備中）'), go: this.go('pref', p),
        style: 'min-height:56px;padding:8px 10px;border-radius:12px;text-align:left;display:flex;flex-direction:column;gap:2px;border:1px solid ' + (lv ? '#CBB98F' : '#E1D5B8') + ';background:' + (lv ? '#FFFFFF' : 'transparent') + ';color:' + (lv ? '#221F1A' : '#8A8272'), subStyle: 'font-size:12px;font-weight:700;color:' + (lv ? 'var(--accent-deep, #8E2F1C)' : '#8A8272') };
    }) })).filter(r => r.prefs.length);
    
    // pref
    const lp = L[s.pref], cities = lp ? lp.cities.map(c => ({ name: c[0], n: c[1] + '軒', w: Math.round(c[1] / lp.cities[0][1] * 100) + '%', aria: s.pref + c[0] + 'の銭湯一覧へ', go: this.go('city', s.pref, c[0]) })) : [];
        const base = s.pref ? this.prefSentos(s.pref).slice().sort((a, b) => a.km - b.km) : [];
    const prSrc = lp ? base.filter(i => i.live).slice(0, 2) : [];
    // city
    const f = s.f;
    let list = base.filter(i => (s.kind === 'all' || i.kind === s.kind) && (!f.open || i.live) && (!f.sauna || i.sauna) && (!f.cold || i.cold) && (!f.outdoor || i.outdoor) && (!f.parking || i.parking) && (!f.towel || i.towel) && (!f.late || i.ch >= 25) && (!f.pub || i.pub));
    if (s.sort === 'near') list = list.slice().sort((a, b) => a.km - b.km); else if (s.sort === 'price') list = list.slice().sort((a, b) => a.price - b.price); else if (s.sort === 'late') list = list.slice().sort((a, b) => b.ch - a.ch); else list = list.slice().sort((a, b) => (b.live ? 1 : 0) - (a.live ? 1 : 0));
    const kc = k => base.filter(i => k === 'all' || i.kind === k).length;
    const kinds = [['all', 'すべて'], ['sento', '銭湯'], ['super', 'スーパー銭湯']].map(d => ({ label: d[1] + '（' + kc(d[0]) + '）', on: s.kind === d[0], pick: () => this.setState({ kind: d[0] }), style: chip(s.kind === d[0]) }));
    const FL = [['open', '今営業中'], ['sauna', 'サウナあり'], ['cold', '水風呂あり'], ['outdoor', '露天風呂'], ['parking', '駐車場あり'], ['towel', 'レンタルタオルあり'], ['late', '深夜営業（25時〜）'], ['pub', '公営施設']];
    const filters = FL.map(d => ({ label: d[1], on: !!f[d[0]], pick: () => this.setState({ f: { ...f, [d[0]]: !f[d[0]] } }), style: chip(!!f[d[0]]) }));
    const sorts = [['near', '近い順'], ['rec', 'おすすめ順'], ['price', '料金が安い順'], ['late', '遅くまで営業']].map(d => ({ label: d[1], on: s.sort === d[0], pick: () => this.setState({ sort: d[0] }), style: chip(s.sort === d[0]) }));
    const crumbs = [{ label: '全国', go: this.go('top'), sep: false, cur: false }];
    if (s.page !== 'top' && s.pref) crumbs.push({ label: s.pref, go: this.go('pref', s.pref), sep: true, cur: s.page === 'pref' });
    if (s.page === 'city') crumbs.push({ label: s.city, go: this.go('city', s.pref, s.city), sep: true, cur: true });
    crumbs.forEach(c => { c.style = 'border:0;background:transparent;padding:0;min-height:44px;font-size:13px;color:' + (c.cur ? '#221F1A' : '#1D6660') + ';font-weight:' + (c.cur ? '700' : '400') + ';text-decoration:' + (c.cur ? 'none' : 'underline'); });
    const di = this.day(), tb = (on) => chip(on).replace('min-height:40px;padding:0 14px', 'min-height:32px;padding:0 10px').replace('font-size:13px', 'font-size:12px');
    const dt = { dateVal: s.date, onDate: e => { if (e.target.value) this.setState({ date: e.target.value }); }, prevDay: () => this.setState({ date: this.shift(-1) }), nextDay: () => this.setState({ date: this.shift(1) }),
      dtLabel: di.m + '/' + di.d + '（' + ['月', '火', '水', '木', '金', '土', '日'][di.dow] + (di.hol ? '・' + di.holName : '') + '）',
      timeBtns: [[360, '6:00'], [720, '12:00'], [1080, '18:00'], [1440, '24:00']].map(x => ({ label: x[1], on: x[0] === s.tmin, pick: () => this.setState({ tmin: x[0] }), style: tb(x[0] === s.tmin) })) };
    const bs = this.state.bi || 0, mk = (items, p) => { const n = Math.max(items.length, 1), ix = bs % n, o = {}; o[p + 'Items'] = items; o[p + 'Has'] = items.length > 0; o[p + 'Track'] = 'display:flex;transition:transform .6s ease;transform:translateX(-' + ix * 100 + '%)'; o[p + 'Dots'] = items.map((_, k) => ({ aria: (k + 1) + '番目のPRを表示', style: 'width:' + (k === ix ? 18 : 8) + 'px;height:8px;border-radius:999px;background:' + (k === ix ? 'var(--accent)' : '#CBB98F') + ';transition:all .3s', pick: () => { this._pz = Date.now() + 8000; this.setState({ bi: k }); } })); return o; };
    const bn = Object.assign(mk(base.filter(i => i.live).slice(0, 3).map(i => this.view(i)), 'pb'), mk([], 'cb'));
    const paid = !!(s.v.billing && s.v.billing.paid); // 無料公開中は広告（PR枠）を出さない
    if (s.bc || !paid) { bn.pbHas = false; bn.cbHas = false; }
    const hasB = (s.page === 'pref' && bn.pbHas) || (s.page === 'city' && bn.cbHas);
    return { closeBanner: () => this.setState({ bc: true }), footStyle: 'padding:40px 16px ' + (hasB ? '160px' : '32px') + ';font-size:12px;color:#5B5648', ...dt, accent, accentInk, isTop: s.page === 'top', isPref: s.page === 'pref', isCity: s.page === 'city', goTop: s.sel ? this.go('pref', s.sel) : this.go('top'),
      guess: !s.sel && s.page !== 'top' && s.guess.includes('選んでください') ? '現在地を取得できないため、選んだ都道府県を表示しています' : s.guess, hasSel: !!s.sel, noSel: !s.sel, retryLoc: () => { this.setState({ guess: '現在地を確認中…' }); this.locate(true); }, goHome: s.sel ? this.go('pref', s.sel) : this.go('top'), goAll: this.go('top'), prefWait: !s.pref, prefReady: !!s.pref, relocate: () => { this.setState({ guess: '現在地を確認中…' }); this.locate(true); }, regions, noRegion: regions.length === 0, kinds, listTitle: (f.open ? '今営業中の' : '') + (s.kind === 'super' ? 'スーパー銭湯' : s.kind === 'sento' ? '銭湯' : '銭湯・スーパー銭湯') + (f.open ? '' : '一覧'), originNote: s.pos ? '距離は、現在地からの直線距離です。' : '位置情報が使えないため、距離は県の中心からの直線距離の目安です。',
      prefName: s.pref, prefLive: !!lp, prefSoon: !!s.pref && !lp, prefCount: lp ? lp.n + '軒' : '', cities, showPR: paid, prefPR: prSrc.map(i => this.view(i)),
      cityName: s.city, cityCount: base.length, filters, sorts, list: list.map(i => this.view(i)), listCount: list.length, listEmpty: list.length === 0,
      ...bn, crumbs,
      clear: () => this.setState({ f: { open: false, sauna: false, cold: false, outdoor: false, parking: false, late: false, pub: false } }) };
  }
}`;

const head = (title, h) => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap" rel="stylesheet">
<style>
body{margin:0}
button{font-family:inherit;cursor:pointer}
a{color:#1D6660}a:hover{color:#13504A}
input{font-family:inherit}
</style>
</helmet>
`;
const tail = (h, w) => `</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"accentColor":{"editor":"color","default":"#E66B5B","options":["#E66B5B","#2B72A1","#D8C09D"],"section":"メインカラー"},"$preview":{"width":${w},"height":${h}}}'>${LOGIC}
</script>
</body>
</html>
`;

function tpl(m) {
  const BAR = "<div style=\"background:#FFF7EF;border-bottom:1px solid #E1D5B8\"><div style=\"max-width:none;margin:0 auto;padding:6px 32px;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:12px;color:#5B5648\"><span style=\"font-weight:700;color:#221F1A\">デモ：{{dtLabel}}</span><button onClick=\"{{prevDay}}\" aria-label=\"前の日\" style=\"min-height:32px;min-width:32px;border-radius:999px;border:1px solid #CBB98F;background:#FFFFFF;font-size:12px\">◀</button><input type=\"date\" value=\"{{dateVal}}\" min=\"2026-01-01\" max=\"2027-12-31\" onChange=\"{{onDate}}\" aria-label=\"デモの日付\" style=\"min-height:32px;box-sizing:border-box;padding:0 8px;border:1px solid #CBB98F;border-radius:8px;font-size:12px;background:#FFFFFF;color:#221F1A\"><button onClick=\"{{nextDay}}\" aria-label=\"次の日\" style=\"min-height:32px;min-width:32px;border-radius:999px;border:1px solid #CBB98F;background:#FFFFFF;font-size:12px\">▶</button><span style=\"flex-basis:100%;height:0\"></span><span>時刻</span><sc-for list=\"{{timeBtns}}\" as=\"b\" hint-placeholder-count=\"4\"><button onClick=\"{{b.pick}}\" aria-pressed=\"{{b.on}}\" style=\"{{b.style}}\">{{b.label}}</button></sc-for></div></div>\n\n".replace(/^/, '') && (m ? "<div style=\"background:#FFF7EF;border-bottom:1px solid #E1D5B8\"><div style=\"padding:8px 16px;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:12px;color:#5B5648\"><span style=\"font-weight:700;color:#221F1A\">デモ：{{dtLabel}}</span><button onClick=\"{{prevDay}}\" aria-label=\"前の日\" style=\"min-height:32px;min-width:32px;border-radius:999px;border:1px solid #CBB98F;background:#FFFFFF;font-size:12px\">◀</button><input type=\"date\" value=\"{{dateVal}}\" min=\"2026-01-01\" max=\"2027-12-31\" onChange=\"{{onDate}}\" aria-label=\"デモの日付\" style=\"min-height:32px;box-sizing:border-box;padding:0 8px;border:1px solid #CBB98F;border-radius:8px;font-size:12px;background:#FFFFFF;color:#221F1A\"><button onClick=\"{{nextDay}}\" aria-label=\"次の日\" style=\"min-height:32px;min-width:32px;border-radius:999px;border:1px solid #CBB98F;background:#FFFFFF;font-size:12px\">▶</button><span style=\"flex-basis:100%;height:0\"></span><span>時刻</span><sc-for list=\"{{timeBtns}}\" as=\"b\" hint-placeholder-count=\"4\"><button onClick=\"{{b.pick}}\" aria-pressed=\"{{b.on}}\" style=\"{{b.style}}\">{{b.label}}</button></sc-for></div></div>\n\n" : "<div style=\"background:#FFF7EF;border-bottom:1px solid #E1D5B8\"><div style=\"max-width:none;margin:0 auto;padding:6px 32px;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:12px;color:#5B5648\"><span style=\"font-weight:700;color:#221F1A\">デモ：{{dtLabel}}</span><button onClick=\"{{prevDay}}\" aria-label=\"前の日\" style=\"min-height:32px;min-width:32px;border-radius:999px;border:1px solid #CBB98F;background:#FFFFFF;font-size:12px\">◀</button><input type=\"date\" value=\"{{dateVal}}\" min=\"2026-01-01\" max=\"2027-12-31\" onChange=\"{{onDate}}\" aria-label=\"デモの日付\" style=\"min-height:32px;box-sizing:border-box;padding:0 8px;border:1px solid #CBB98F;border-radius:8px;font-size:12px;background:#FFFFFF;color:#221F1A\"><button onClick=\"{{nextDay}}\" aria-label=\"次の日\" style=\"min-height:32px;min-width:32px;border-radius:999px;border:1px solid #CBB98F;background:#FFFFFF;font-size:12px\">▶</button><span style=\"flex-basis:100%;height:0\"></span><span>時刻</span><sc-for list=\"{{timeBtns}}\" as=\"b\" hint-placeholder-count=\"4\"><button onClick=\"{{b.pick}}\" aria-pressed=\"{{b.on}}\" style=\"{{b.style}}\">{{b.label}}</button></sc-for></div></div>\n\n");
  const P = m ? '16px' : '24px', W = m ? '' : 'max-width:none;margin:0 auto;';
  const sec = (id, en, ja, body) => `<div style="${W}padding:${m ? '28px 16px 0' : '40px 32px 0'};display:flex;flex-direction:column;gap:${m ? '12px' : '16px'}"><div style="display:flex;flex-direction:column;gap:6px"><div style="font-size:12px;font-weight:700;color:#5B5648;letter-spacing:.12em">${en}</div><h2 style="margin:0;font-family:'Shippori Mincho',serif;font-size:${m ? '24px' : '30px'}">${ja}</h2></div>${body}</div>`;
  const card = `<div style="background:#FFFFFF;border:1px solid #E1D5B8;border-radius:16px;padding:${m ? '14px' : '16px 20px'};display:flex;flex-direction:column;gap:8px;min-width:0;position:relative">
        <div style="display:grid;grid-template-columns:minmax(0,1fr) 84px auto;align-items:center;gap:4px 8px"><span style="display:contents"><span style="grid-column:1;font-family:'Shippori Mincho',serif;font-weight:700;font-size:${m ? '18px' : '20px'}">{{c.name}}</span><sc-if value="{{c.isSuper}}" hint-placeholder-val="{{ false }}"><span style="grid-column:2;justify-self:start;padding:2px 8px;border-radius:6px;background:#1D6660;color:#FFFFFF;font-size:11px;font-weight:700;white-space:nowrap">スーパー銭湯</span></sc-if></span><span style="grid-column:3;justify-self:end;{{c.openStyle}};white-space:nowrap">{{c.openLabel}}</span></div>
        <div style="font-size:13px;color:#5B5648">{{c.area}}<span style="margin-left:8px;font-weight:700;color:#1D6660">{{c.dist}}</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px 14px;font-size:14px;font-weight:700"><span>{{c.hours}}</span><span>{{c.price}}</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px"><sc-for list="{{c.tags}}" as="g" hint-placeholder-count="3"><span style="padding:2px 10px;border-radius:999px;background:#EFE5D2;font-size:12px">{{g.t}}</span></sc-for></div>
        <a href="${m ? 'PublicMobile' : 'PublicPC'}.dc.html" aria-label="{{c.name}}の詳細ページを見る" style="position:absolute;top:0;right:0;bottom:0;left:0;font-size:0;border-radius:16px">詳細ページを見る</a>
      </div>`;
  const rowCard = `<div style="background:#FFFFFF;border:1px solid #E1D5B8;border-radius:12px;padding:8px 16px;display:grid;grid-template-columns:minmax(260px,2fr) minmax(280px,2.2fr) minmax(200px,1.6fr) minmax(160px,1.4fr);align-items:center;gap:4px 20px;min-width:0;position:relative">
        <div style="display:grid;grid-template-columns:minmax(0,1fr) 88px 80px;align-items:center;gap:4px 10px;min-width:0"><span style="display:contents"><span style="grid-column:1;font-family:'Shippori Mincho',serif;font-weight:700;font-size:17px">{{c.name}}</span><sc-if value="{{c.isSuper}}" hint-placeholder-val="{{ false }}"><span style="grid-column:2;justify-self:start;padding:2px 8px;border-radius:6px;background:#1D6660;color:#FFFFFF;font-size:11px;font-weight:700;white-space:nowrap">スーパー銭湯</span></sc-if></span><span style="grid-column:3;justify-self:start;{{c.openStyle}};white-space:nowrap">{{c.openLabel}}</span></div>
        <div style="font-size:13px;color:#5B5648">{{c.area}}<span style="margin-left:8px;font-weight:700;color:#1D6660">{{c.dist}}</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:4px 14px;font-size:14px;font-weight:700"><span>{{c.hours}}</span><span>{{c.price}}</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:4px"><sc-for list="{{c.tags}}" as="g" hint-placeholder-count="3"><span style="padding:2px 10px;border-radius:999px;background:#EFE5D2;font-size:12px">{{g.t}}</span></sc-for></div>
        <a href="PublicPC.dc.html" aria-label="{{c.name}}の詳細ページを見る" style="position:absolute;top:0;right:0;bottom:0;left:0;font-size:0;border-radius:12px">詳細ページを見る</a>
      </div>`;
  const rowsOf = (list) => `<div style="display:grid;grid-template-columns:1fr;gap:6px"><sc-for list="{{${list}}}" as="c" hint-placeholder-count="6">${rowCard}</sc-for></div>`;
  const cardsOf = (list, cols) => `<div style="display:grid;grid-template-columns:${m ? '1fr' : 'repeat(' + cols + ',1fr)'};gap:${m ? '10px' : '16px'}"><sc-for list="{{${list}}}" as="c" hint-placeholder-count="3">${card}</sc-for></div>`;
  const banner = (k) => '<sc-if value="{{' + k + 'Has}}" hint-placeholder-val="{{ true }}"><div style="position:fixed;left:10px;right:10px;bottom:calc(24px + env(safe-area-inset-bottom, 0px));z-index:50;display:flex;flex-direction:column;gap:0;background:#FFF7EF;border-radius:16px;box-shadow:0 6px 20px rgba(34,31,26,.28)"><button onClick="{{closeBanner}}" aria-label="バナーを閉じる" style="position:absolute;top:-18px;right:-8px;z-index:2;width:44px;height:44px;padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center"><span style="width:32px;height:32px;border-radius:50%;border:1px solid #CBB98F;background:#FFFFFF;color:#221F1A;font-size:18px;line-height:30px;text-align:center;box-shadow:0 2px 6px rgba(34,31,26,.25)">×</span></button><div style="overflow:hidden;border-radius:14px;border:1.5px solid var(--accent);background:#FFF7EF"><div style="{{' + k + 'Track}}"><sc-for list="{{' + k + 'Items}}" as="c" hint-placeholder-count="2"><a href="PublicMobile.dc.html" style="flex:0 0 100%;box-sizing:border-box;display:flex;align-items:center;gap:10px;min-height:64px;padding:10px 12px;color:#221F1A;text-decoration:none"><span style="padding:2px 10px;border-radius:999px;background:var(--accent);color:var(--accent-ink);font-size:11px;font-weight:700;flex:none">PR</span><span style="display:flex;flex-direction:column;gap:2px;min-width:0;flex:1"><span style="font-family:\'Shippori Mincho\',serif;font-weight:700;font-size:16px">{{c.name}}</span><span style="font-size:12px;color:#5B5648">{{c.hours}}　{{c.price}}</span></span><span style="font-weight:700;font-size:13px;color:#1D6660;flex:none">詳しく ›</span></a></sc-for></div></div><div style="display:flex;justify-content:center;gap:2px;margin-top:-2px"><sc-for list="{{' + k + 'Dots}}" as="d" hint-placeholder-count="2"><button onClick="{{d.pick}}" aria-label="{{d.aria}}" style="position:relative;z-index:1;min-width:36px;min-height:44px;margin:-10px 0;padding:0;border:0;background:transparent;display:inline-flex;align-items:center;justify-content:center"><span style="{{d.style}}"></span></button></sc-for></div></div></sc-if>';
  const prBlock = (list) => `<div style="background:#FFF7EF;border:1.5px solid var(--accent);border-radius:16px;padding:${m ? '12px' : '16px 20px'};display:flex;flex-direction:column;gap:10px"><div style="display:flex;align-items:center;gap:8px"><span style="padding:2px 10px;border-radius:999px;background:var(--accent);color:var(--accent-ink);font-size:11px;font-weight:700">PR</span><span style="font-weight:700;font-size:14px">注目の銭湯</span></div>${cardsOf(list, m ? 2 : 4)}</div>`;
  const crumbs = `<div style="${W}padding:${m ? '8px 16px 0' : '8px 32px 0'};display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:13px"><sc-for list="{{crumbs}}" as="b" hint-placeholder-count="3"><span style="display:inline-flex;align-items:center;gap:4px"><sc-if value="{{b.sep}}" hint-placeholder-val="{{ false }}"><span style="color:#8A8272">›</span></sc-if><button onClick="{{b.go}}" style="{{b.style}}">{{b.label}}</button></span></sc-for></div>`;
  return `<div style="min-height:${m ? '1500px' : '1100px'};background:#F7F1E6;color:#221F1A;font-family:'Zen Kaku Gothic New',sans-serif;font-size:15px;--accent:{{accent}};--accent-ink:{{accentInk}}">

<div style="background:#FFFFFF;border-bottom:1px solid #E1D5B8">
  <div style="${W}padding:${m ? '10px 16px' : '6px 32px'};display:flex;align-items:center;justify-content:space-between;gap:12px">
    <button onClick="{{goTop}}" aria-label="銭湯ナビ 現在地のトップへ" style="border:0;background:transparent;padding:0;min-height:44px;font-family:'Shippori Mincho',serif;font-weight:700;font-size:${m ? '20px' : '24px'};color:#221F1A">銭湯ナビ<span style="font-size:11px;font-weight:500;color:#5B5648;margin-left:6px">街の銭湯を探す</span></button>
    <div style="display:flex;align-items:center;gap:${m ? '0' : '8px'};font-size:${m ? '12px' : '14px'}">
      ${m ? '' : '<span style="color:#8A8272;font-size:13px">オーナーの方へ</span>'}
    </div>
  </div>
</div>

${m ? BAR.replace('<span style="font-weight:700;color:#221F1A">デモ','<span style="flex-basis:100%;font-weight:700;color:#221F1A">デモ') : BAR.split('<span style="flex-basis:100%;height:0"></span>').join('')}<sc-if value="{{isTop}}" hint-placeholder-val="{{ true }}">
  <div style="background:#EFE5D2;border-bottom:1px solid #E1D5B8">
    <div style="${W}padding:${m ? '28px 16px' : '48px 32px'};display:flex;flex-direction:column;gap:${m ? '12px' : '16px'}">
      <h1 style="margin:0;font-family:'Shippori Mincho',serif;font-size:${m ? '28px' : '44px'};line-height:1.35">全国の都道府県から、<br>銭湯を探す。</h1>
      <div style="color:#5B5648;font-size:${m ? '13px' : '15px'};line-height:1.7">都道府県ごとにトップページがあります。下の一覧から都道府県を選んでください。</div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px"><sc-if value="{{hasSel}}" hint-placeholder-val="{{ false }}"><button onClick="{{goHome}}" style="min-height:48px;padding:0 20px;border-radius:12px;border:0;background:var(--accent);color:var(--accent-ink);font-weight:700;font-size:15px">現在地の都道府県トップへ</button></sc-if><sc-if value="{{noSel}}" hint-placeholder-val="{{ true }}"><button onClick="{{retryLoc}}" style="min-height:48px;padding:0 20px;border-radius:12px;border:1px solid #221F1A;background:#FFFFFF;color:#221F1A;font-weight:700;font-size:15px">現在地をもう一度取得する</button></sc-if><span style="font-size:12px;color:#5B5648">📍 {{guess}}</span></div>
    </div>
  </div>
  ${sec('area', 'AREA', '地域から探す', `<sc-for list="{{regions}}" as="r" hint-placeholder-count="3"><div style="display:flex;flex-direction:column;gap:8px"><div style="font-weight:700;font-size:15px">{{r.name}}</div><div style="display:grid;grid-template-columns:repeat(${m ? '2' : '6'},1fr);gap:8px"><sc-for list="{{r.prefs}}" as="p" hint-placeholder-count="4"><button onClick="{{p.go}}" aria-label="{{p.aria}}" style="{{p.style}}"><span style="font-weight:700;font-size:14px">{{p.name}}</span><span style="{{p.subStyle}}">{{p.sub}}</span></button></sc-for></div></div></sc-for><sc-if value="{{noRegion}}" hint-placeholder-val="{{ false }}"><div style="padding:24px;text-align:center;color:#5B5648;background:#FFFFFF;border:1px solid #E1D5B8;border-radius:16px">該当する都道府県がありません。</div></sc-if><div style="font-size:12px;color:#5B5648;line-height:1.7">※掲載数はサンプルです。「準備中」の都道府県は、順次掲載を広げていきます。</div>`)}
</sc-if>

<sc-if value="{{isPref}}" hint-placeholder-val="{{ false }}">
  ${crumbs}
  <div style="${W}padding:${m ? '8px 16px 0' : '0 32px'};display:flex;flex-direction:column;gap:${m ? '16px' : '10px'}">
    <sc-if value="{{prefWait}}" hint-placeholder-val="{{ false }}"><div style="padding:${m ? '40px 16px' : '64px'};text-align:center;background:#FFFFFF;border:1px solid #E1D5B8;border-radius:16px;line-height:1.8"><div style="font-weight:700;font-size:17px">📍 現在地を確認中…</div><div style="font-size:13px;color:#5B5648">位置情報から、お近くの都道府県のトップページを表示します。</div><button onClick="{{goAll}}" style="margin-top:12px;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid #221F1A;background:#FFFFFF;font-weight:700;color:#221F1A">都道府県を選ぶ</button></div></sc-if>
    <sc-if value="{{prefReady}}" hint-placeholder-val="{{ true }}"><div style="display:flex;flex-direction:column;gap:${m ? '16px' : '10px'}">
    <h1 style="margin:0;font-family:'Shippori Mincho',serif;font-size:${m ? '28px' : '26px'}">{{prefName}}の銭湯<span style="font-size:${m ? '14px' : '16px'};font-weight:500;color:#5B5648;margin-left:10px">{{prefCount}}</span></h1>
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:12px;color:#5B5648"><span>📍 {{guess}}</span><button onClick="{{relocate}}" style="min-height:32px;padding:0 10px;border-radius:999px;border:1px solid #CBB98F;background:#FFFFFF;font-size:12px;color:#221F1A">現在地から選び直す</button><button onClick="{{goAll}}" style="min-height:32px;padding:0 10px;border-radius:999px;border:1px solid #221F1A;background:#FFFFFF;font-size:12px;font-weight:700;color:#221F1A">他の都道府県を選ぶ</button></div>
    <sc-if value="{{prefLive}}" hint-placeholder-val="{{ true }}">
      ${m ? '' : '<sc-if value="{{showPR}}" hint-placeholder-val="{{ false }}">' + prBlock('prefPR') + '</sc-if>'}
      <h2 style="margin:0;font-family:'Shippori Mincho',serif;font-size:${m ? '20px' : '16px'}">{{listTitle}}</h2>
      <div style="background:#FFFFFF;border:1px solid #E1D5B8;border-radius:16px;padding:${m ? '12px' : '8px 16px'};display:flex;${m ? 'flex-direction:column;gap:10px' : 'flex-direction:row;flex-wrap:wrap;align-items:center;gap:8px 28px'}">
        <div style="font-weight:700;font-size:14px">絞り込み</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span style="font-size:12px;color:#5B5648">区分</span><sc-for list="{{kinds}}" as="k" hint-placeholder-count="3"><button onClick="{{k.pick}}" aria-pressed="{{k.on}}" style="{{k.style}}">{{k.label}}</button></sc-for></div>
        <div style="display:flex;flex-wrap:wrap;gap:8px"><sc-for list="{{filters}}" as="f" hint-placeholder-count="5"><button onClick="{{f.pick}}" aria-pressed="{{f.on}}" style="{{f.style}}">{{f.label}}</button></sc-for></div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span style="font-size:12px;color:#5B5648">並び替え</span><sc-for list="{{sorts}}" as="o" hint-placeholder-count="3"><button onClick="{{o.pick}}" aria-pressed="{{o.on}}" style="{{o.style}}">{{o.label}}</button></sc-for></div>
      </div>
      <div style="font-size:14px"><b>{{listCount}}</b> 軒が見つかりました（全 {{cityCount}} 軒中）</div>
      ${m ? cardsOf('list', 2) : rowsOf('list')}
      <sc-if value="{{listEmpty}}" hint-placeholder-val="{{ false }}"><div style="padding:32px 16px;text-align:center;background:#FFFFFF;border:1px solid #E1D5B8;border-radius:16px;line-height:1.8">条件に合う銭湯がありません。<br><button onClick="{{clear}}" style="margin-top:8px;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid #221F1A;background:#FFFFFF;font-weight:700">絞り込みを解除する</button></div></sc-if>
      <div style="font-size:12px;color:#5B5648;line-height:1.7">※「今営業中」は、上の日付と時刻で判定します。{{originNote}}モックアップでは、どの銭湯の「詳細ページ」も、梅の湯のページに移動します。掲載内容はサンプルです。</div>
      ${m ? banner('pb') : ''}
    </sc-if>
    <sc-if value="{{prefSoon}}" hint-placeholder-val="{{ false }}"><div style="padding:${m ? '28px 16px' : '40px'};text-align:center;background:#FFFFFF;border:1px solid #E1D5B8;border-radius:16px;line-height:1.8"><div style="font-weight:700;font-size:17px">この都道府県は準備中です</div><div style="font-size:13px;color:#5B5648">掲載を順次広げています。お近くの銭湯の情報提供・掲載のご希望をお待ちしています。</div></div></sc-if>
    </div></sc-if>
  </div>
</sc-if>

<div style="${m ? '{{footStyle}}' : W + 'padding:24px 32px 32px;font-size:12px;color:#5B5648'}">© 銭湯ナビ（仮）</div>
</div>
`;
}

const LOGIC_PC = "min-height:32px;padding:0 12px;border-radius:999px;font-size:12px;font-weight:700;border:1px solid ";
fs.writeFileSync(dir + '/SearchPC.dc.html', (head('検索サイト（PC）') + tpl(false) + tail(1100, 1440)).replace("'min-height:40px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:700;border:1px solid '", "'" + LOGIC_PC + "'"));
fs.writeFileSync(dir + '/SearchMobile.dc.html', head('検索サイト（モバイル）') + tpl(true) + tail(1500, 430));
console.log('ok');
