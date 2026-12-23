// 編集画面の項目の定義と、入力値の検査
export type Value = string | number | null;
export type Values = Record<string, Value>;
export type Field = {
  col: string;
  label: string;
  type: 'text' | 'area' | 'int' | 'float' | 'bool' | 'select' | 'date' | 'url';
  options?: [string, string][];
  required?: boolean;
};

const f = (col: string, label: string, type: Field['type'] = 'text', extra: Partial<Field> = {}): Field => ({ col, label, type, ...extra });

export const CATEGORY: [string, string][] = [['sento', '銭湯'], ['super_sento', 'スーパー銭湯']];
export const OPERATOR: [string, string][] = [['private', '民営'], ['public', '公営']];
export const STATUS: [string, string][] = [['published', '公開'], ['pending', '確認中'], ['closed', '閉店']];
export const THEME: [string, string][] = [['beni', '湯あがりべに'], ['fuji', '富士あお'], ['hinoki', 'ヒノキいろ']];

export const BASIC: Field[] = [
  f('name', '店舗名', 'text', { required: true }),
  f('name_kana', 'ふりがな', 'text', { required: true }),
  f('former_names', '旧称'),
  f('category', '区分', 'select', { options: CATEGORY, required: true }),
  f('operator_type', '運営主体', 'select', { options: OPERATOR, required: true }),
  f('municipality', '市区町村', 'text', { required: true }),
  f('address', '住所'),
  f('postal_code', '郵便番号'),
  f('lat', '緯度', 'float'),
  f('lng', '経度', 'float'),
  f('phone', '電話番号'),
  f('description', '紹介文', 'area'),
  f('bath_note', '浴槽の補足', 'area'),
  f('special_closure_note', '休業の補足'),
  f('theme_color', 'メインカラー', 'select', { options: THEME, required: true }),
  f('official_url', '公式サイト', 'url'),
  f('sns_url', 'SNS', 'url'),
  f('status', 'ステータス', 'select', { options: STATUS, required: true }),
  f('data_source', 'データソース（公開しません）', 'text', { required: true }),
  f('last_verified_at', '最終確認日（公開しません）', 'date', { required: true }),
  f('union_id', '所属組合（公開しません）', 'select', { options: [] }),
];

export const PLANS = [['weekday', '平日'], ['holiday', '土日祝'], ['season', '特定']] as const;
export const PRICE_FIELDS: Field[] = [f('adult', '大人', 'int'), f('child', '中人', 'int'), f('infant', '小人', 'int')];
export const SEASON_FIELDS: Field[] = [f('season_name', '特定料金の名称'), f('season_period', '特定料金の適用期間')];

export const SAUNA_TYPES = [['hot', '高温サウナ'], ['low', '低温サウナ'], ['mist', 'ミストサウナ']] as const;
export const GENDERS = [['male', '男湯'], ['female', '女湯']] as const;
export const SAUNA_FIELDS: Field[] = [
  f('has_sauna', '有無', 'bool'), f('temperature_c', '温度℃', 'int'), f('capacity', '定員', 'int'), f('extra_fee', '追加料金', 'int'),
  f('has_loyly', 'ロウリュ', 'bool'), f('loyly_schedule', 'ロウリュの時間'),
];
export const COLD_FIELDS: Field[] = [
  f('has_cold_bath', '有無', 'bool'), f('temperature_c', '温度℃', 'int'),
  f('water_source', '水源', 'select', { options: [['groundwater', '天然地下水'], ['chiller', 'チラー（人工冷却）']] }),
];

/** 銭湯ごとに1行の設備テーブル */
export const SINGLE: { table: string; title: string; fields: Field[] }[] = [
  { table: 'amenities', title: '休憩・サロン・サービス', fields: [
    f('has_rest_area', '休憩スペース', 'bool'), f('rest_area_type', '休憩スペースの種類'), f('rest_area_capacity', '休憩の定員', 'int'), f('totonoi_chair_count', 'ととのいイスの数', 'int'),
    f('has_food_corner', '食事処・軽食', 'bool'), f('has_vending_machine', '自販機・ドリンクバー', 'bool'), f('has_massage_chair', 'マッサージ機', 'bool'),
    f('has_cut_salon', 'カットサロン', 'bool'), f('cut_salon_price_from', 'カットの料金（から）', 'int'),
    f('has_nail_salon', '爪切りサロン', 'bool'), f('nail_salon_price_from', '爪切りの料金（から）', 'int'),
    f('has_massage_service', 'マッサージ', 'bool'), f('massage_price_from', 'マッサージの料金（から）', 'int'),
    f('has_tv_manga_corner', 'テレビ・漫画', 'bool'), f('has_coin_laundry', 'コインランドリー', 'bool'),
    f('other_facility_1_name', 'その他設備1'), f('other_facility_1_fee', 'その他設備1の料金', 'int'),
    f('other_facility_2_name', 'その他設備2'), f('other_facility_2_fee', 'その他設備2の料金', 'int'),
  ] },
  { table: 'parking', title: '駐車場・アクセス', fields: [
    f('has_parking', '駐車場', 'bool'), f('capacity', '台数', 'int'), f('fee_type', '料金区分', 'select', { options: [['free', '無料'], ['paid', '有料']] }),
    f('fee_amount', '駐車料金'), f('roof_type', '屋根', 'select', { options: [['covered', 'あり'], ['uncovered', 'なし'], ['partial', '一部']] }),
    f('has_bicycle_parking', '駐輪場', 'bool'), f('bicycle_capacity', '駐輪の台数', 'int'), f('nearest_station', '最寄り駅'), f('walk_minutes_from_station', '駅から徒歩（分）', 'int'),
  ] },
  { table: 'rental_amenities', title: 'レンタル', fields: [
    f('towel_rental', 'レンタルタオル', 'bool'), f('towel_rental_fee', 'タオルの料金', 'int'), f('shampoo_provided', 'シャンプー備え付け', 'bool'),
    f('dryer_type', 'ドライヤー', 'select', { options: [['free', '無料'], ['paid', '有料'], ['none', 'なし']] }), f('locker_type', 'ロッカー'), f('has_baby_bed', 'ベビーベッド', 'bool'),
  ] },
  { table: 'accessibility', title: 'バリアフリー・利用', fields: [
    f('wheelchair_accessible', '車椅子対応', 'bool'), f('accessibility_note', 'バリアフリーの補足'), f('stroller_allowed', 'ベビーカー', 'bool'),
    f('tattoo_policy', 'タトゥー', 'select', { options: [['allowed', '可'], ['not_allowed', '不可'], ['consult', '要相談']] }),
    f('foreign_language_support', '外国語対応', 'bool'), f('foreign_language_note', '外国語の補足'),
  ] },
  { table: 'payment_info', title: '決済・割引', fields: [
    f('credit_card_accepted', 'クレジットカード', 'bool'), f('discount_ticket_available', '回数券・割引券', 'bool'), f('discount_note', '割引の説明'),
  ] },
  { table: 'onsen_detail', title: '温泉', fields: [f('source_name', '源泉名'), f('quality', '泉質')] },
];

export const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** "9:00" → "09:00"。24時を超える時刻（25:00）も可で、36:00（翌正午）まで。形式が違えば null */
export function parseTime(s: string): string | null {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(s.normalize('NFKC').trim());
  if (!m || Number(m[1]) > 36) return null;
  return `${m[1]!.padStart(2, '0')}:${m[2]}`;
}

/** 1項目を検査して DB の値にする。空欄は null */
export function parseField(field: Field, input: string, errors: string[]): Value {
  const raw = input.replaceAll('\r\n', '\n').trim();
  if (raw === '') {
    if (field.required) errors.push(`${field.label}は必須です`);
    return null;
  }
  const bad = (why: string) => (errors.push(`${field.label}：${why}`), null);
  switch (field.type) {
    case 'int': {
      const n = Number(raw.normalize('NFKC').replace(/[,円]/g, ''));
      return Number.isInteger(n) && n >= 0 && n <= 1_000_000 ? n : bad('0以上の整数で入力してください');
    }
    case 'float': {
      const n = Number(raw.normalize('NFKC'));
      const max = field.col === 'lat' ? 90 : 180;
      return Number.isFinite(n) && Math.abs(n) <= max ? n : bad('数値の範囲が正しくありません');
    }
    case 'bool':
      return raw === '1' ? 1 : raw === '0' ? 0 : bad('選び直してください');
    case 'select':
      return !field.options?.length || field.options.some(([v]) => v === raw) ? raw : bad('選び直してください');
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : bad('日付の形式が正しくありません');
    case 'url':
      return /^https?:\/\/\S+$/.test(raw) ? raw : bad('http(s):// で始まる URL を入力してください');
    default:
      return raw.length <= 2000 ? raw : bad('長すぎます');
  }
}

const LABELS = new Map<string, string>([
  ...BASIC.map((x) => [`sento.${x.col}`, x.label] as const),
  ['sento.hours_mode', '営業時間の入力方法'], ['sento.closed_days', '定休日'], ['temporary', '臨時休業日'],
  ...[...WEEKDAYS.map((w) => `${w}曜`), '祝日'].map((l, i) => [`hours.${i}`, l] as const),
  ...PLANS.flatMap(([p, pl]) => [...PRICE_FIELDS, ...SEASON_FIELDS].map((x) => [`price.${p}.${x.col}`, `${pl} ${x.label}`] as const)),
  ...SAUNA_TYPES.flatMap(([t, tl]) => GENDERS.flatMap(([g, gl]) => SAUNA_FIELDS.map((x) => [`sauna.${g}.${t}.${x.col}`, `${gl} ${tl} ${x.label}`] as const))),
  ...GENDERS.flatMap(([g, gl]) => COLD_FIELDS.map((x) => [`cold.${g}.${x.col}`, `${gl} 水風呂 ${x.label}`] as const)),
  ...SINGLE.flatMap((s) => s.fields.map((x) => [`${s.table}.${x.col}`, x.label] as const)),
  ['bath_types', '浴槽'], ['payment_methods', '決済手段'],
]);
export const labelOf = (key: string) => LABELS.get(key) ?? key;
