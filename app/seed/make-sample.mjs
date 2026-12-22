// seed/sample.sql を作り直す：node seed/make-sample.mjs
import { writeFileSync } from 'node:fs';

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
const out = ['-- 開発用の見本データ（モックアップと同じ3店舗）。本番には入れない。make-sample.mjs の生成物'];
const ins = (table, row) => out.push(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const photo = (name, color) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="${color}"/><text x="320" y="195" font-size="40" text-anchor="middle" fill="#5B5648">${name}</text></svg>`);

// 緯度経度は町の付近のおおよその値
const stores = [
  { id: 'umenoyu', name: '梅の湯', kana: 'うめのゆ', city: '横浜市中区', address: '神奈川県横浜市中区日ノ出町3-12-8', phone: '045-231-XXXX', intro: '日ノ出町の住宅街で続く町の銭湯です。サウナと露天風呂をお楽しみください。', weekday: ['15:00', '24:00'], weekend: ['14:00', '24:00'], closed: [1, '月曜日'], station: '日ノ出町駅', walk: 5, parking: true, prices: [520, 550], confirmed: '2026-12-01T00:00:00Z', lat: 35.4439, lng: 139.6266 },
  { id: 'matsunoyu', name: '松の湯', kana: 'まつのゆ', city: '横浜市南区', address: '神奈川県横浜市南区浦舟町1-0-0', phone: '045-000-XXXX', intro: '浦舟町の小さな銭湯です。熱めの湯が自慢です。', weekday: ['16:00', '23:00'], weekend: ['15:00', '23:00'], closed: [3, '水曜日'], station: '阪東橋駅', walk: 7, parking: false, prices: [520, 550], confirmed: null, lat: 35.4376, lng: 139.6243 },
  { id: 'takenoyu', name: '竹の湯', kana: 'たけのゆ', city: '横浜市西区', address: '神奈川県横浜市西区藤棚町2-0-0', phone: '045-111-XXXX', intro: '藤棚商店街の近くにある銭湯です。', weekday: ['15:30', '22:30'], weekend: ['14:00', '22:30'], closed: [5, '金曜日'], station: '西横浜駅', walk: 10, parking: true, prices: [500, 530], confirmed: null, lat: 35.4499, lng: 139.6087 },
];

for (const s of stores) {
  const sento_id = s.id;
  ins('sento', { id: s.id, prefecture_id: 14, name: s.name, name_kana: s.kana, description: s.intro, municipality: s.city, address: s.address, lat: s.lat, lng: s.lng, phone: s.phone,
    adult_price: s.prices[0], sauna_extra_fee: 0, closed_days: s.closed[1], status: 'published', owner_confirmed_at: s.confirmed, data_source: s.confirmed ? '現地取材' : 'AI収集', last_verified_at: '2026-12-01' });
  for (let w = 0; w <= 6; w++) {
    const [open, close] = w === 0 || w === 6 ? s.weekend : s.weekday;
    const off = w === s.closed[0];
    ins('business_hours', { sento_id, weekday: w, open_time: off ? null : open, close_time: off ? null : close, is_closed: off ? 1 : 0 });
  }
  const saunas = [['male', 'hot', 1, 90, 8, 300], ['female', 'hot', 1, 90, 8, 300], ['male', 'low', 1, 60, 6, 0], ['female', 'low', 0, null, null, null], ['male', 'mist', 0, null, null, null], ['female', 'mist', 1, 45, 5, 0]];
  for (const [gender, sauna_type, has_sauna, temperature_c, capacity, extra_fee] of saunas) {
    ins('sauna_facilities', { sento_id, gender, sauna_type, has_sauna, temperature_c, capacity, extra_fee, has_loyly: sauna_type === 'hot' ? 1 : 0, loyly_schedule: sauna_type === 'hot' ? '土日 15時〜（高温サウナ）' : null });
  }
  for (const gender of ['male', 'female']) ins('cold_bath_facilities', { sento_id, gender, has_cold_bath: 1, temperature_c: 17, water_source: 'groundwater' });
  ins('price_plans', { sento_id, plan_type: 'weekday', adult: s.prices[0], child: 200, infant: 80 });
  ins('price_plans', { sento_id, plan_type: 'holiday', adult: s.prices[1], child: 220, infant: 90 });
  ins('price_plans', { sento_id, plan_type: 'season', adult: 600, child: 250, infant: 100, season_name: '冬至ゆず湯・年末年始', season_period: '12/22、12/29〜1/3' });
  ins('amenities', { sento_id, has_rest_area: 1, rest_area_type: '座敷', totonoi_chair_count: 6, has_vending_machine: 1, has_tv_manga_corner: 1, has_cut_salon: 1, cut_salon_price_from: 1500, has_massage_service: 1, massage_price_from: 3000,
    ...(s.id === 'umenoyu' ? { other_facility_1_name: '岩盤浴', other_facility_1_fee: 500, other_facility_2_name: '貸切風呂', other_facility_2_fee: 1500 } : {}) });
  ins('parking', { sento_id, has_parking: s.parking ? 1 : 0, capacity: s.parking ? 12 : null, fee_type: s.parking ? 'free' : null, roof_type: s.parking ? 'partial' : null, has_bicycle_parking: 1, nearest_station: s.station, walk_minutes_from_station: s.walk });
  ins('rental_amenities', { sento_id, towel_rental: 1, towel_rental_fee: 100, shampoo_provided: 1, dryer_type: 'free', locker_type: '100円リターン式', has_baby_bed: 1 });
  ins('accessibility', { sento_id, wheelchair_accessible: 0, accessibility_note: '入口に段差あり', stroller_allowed: 1, tattoo_policy: 'consult' });
  ins('payment_info', { sento_id, credit_card_accepted: 1, discount_ticket_available: 1, discount_note: 'ふれあい入浴デー（毎月26日）' });
  for (const bath_type_id of [1, 2, 3, 5]) ins('sento_bath_types', { sento_id, bath_type_id });
  for (const payment_method_id of [1, 2]) ins('sento_payment_methods', { sento_id, payment_method_id });
}

[['外観', '#D9C3A5'], ['浴室', '#B9D3CE'], ['サウナ室', '#E3B5A9']].forEach(([name, color], i) =>
  ins('photos', { id: `p${i + 1}`, sento_id: 'umenoyu', url: photo(name, color), caption: name, sort_order: i }));
ins('notices', { id: 'n1', sento_id: 'umenoyu', title: '12/30（水）は設備点検のため15時開店になります。', published_at: '2026-12-10T00:00:00Z' });
ins('notices', { id: 'n2', sento_id: 'umenoyu', title: '露天風呂を改修しました。ぜひご利用ください。', published_at: '2026-11-24T00:00:00Z' });

[
  ['2026-11-28', '2026-11-30', '10:00', '16:00', 'season', '紅葉の薬湯', '入浴料のみ', null, '3日間、紅葉をイメージした薬湯をご用意します。'],
  ['2026-12-06', null, '19:00', '21:00', 'sauna', '薪サウナ ロウリュ特別デー', '入浴料のみ', null, '薪サウナで、1時間ごとにスタッフがロウリュを行います。'],
  ['2026-12-13', null, '14:00', '15:30', 'workshop', '初心者向けサウナ講座', '500円（入浴料別）', '定員10名・番台で受付', 'サウナの入り方と水風呂の作法をスタッフが解説します。'],
  ['2026-12-22', null, null, null, 'season', '冬至の柚子湯', '入浴料のみ', null, '終日、柚子をたっぷり浮かべた柚子湯をお楽しみいただけます。'],
  ['2026-12-29', '2027-01-03', '14:00', '22:00', 'special', '年末年始特別営業', '入浴料のみ', null, '年末年始は毎日14時から22時まで営業します。'],
  ['2027-01-01', null, '08:00', '20:00', 'special', '初風呂（元日は朝8時から）', '入浴料のみ', null, '元日は朝8時から営業します。'],
].forEach(([event_date, event_end_date, start_time, end_time, category, title, fee_text, reservation_note, detail], i) =>
  ins('events', { id: `e${i + 1}`, sento_id: 'umenoyu', title, event_date, event_end_date, start_time, end_time, category, fee_text, detail, reservation_required: reservation_note ? 1 : 0, reservation_note }));

// 開発用の運営アカウント（本番には入れない）
ins('owner_accounts', { id: 'dev-admin', phone: '09000000000', email: 'admin@example.test', role: 'admin', display_name: '開発用の管理者' });
ins('owner_accounts', { id: 'dev-staff', phone: '09000000001', email: 'staff@example.test', role: 'staff', display_name: '開発用のスタッフ' });
ins('owner_accounts', { id: 'dev-owner', phone: '09000000002', email: 'owner@example.test', role: 'owner', sento_id: 'umenoyu', display_name: '開発用のオーナー（梅の湯）' });

writeFileSync(new URL('sample.sql', import.meta.url), out.join('\n') + '\n');
