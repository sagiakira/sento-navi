// CSV の読み書きと、取り込み行の検査・重複候補の判定
import { distanceKm } from '../lib/prefectures';
import { CATEGORY, OPERATOR, WEEKDAYS, parseField, parseTime, type Field, type Values } from './fields';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/** Excel で開いても式として実行されないようにして、CSV にする（BOM 付き） */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (x: string | number | null) => {
    let s = x === null ? '' : String(x);
    if (typeof x === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

export const IMPORT_HEADERS = [
  '店舗名', 'ふりがな', '都道府県', '市区町村', '住所', '電話番号', '緯度', '経度', '区分', '運営主体',
  '平日開店', '平日閉店', '土日祝開店', '土日祝閉店', '定休日',
  '平日大人', '平日中人', '平日小人', '土日祝大人', '土日祝中人', '土日祝小人',
  '最寄り駅', '駅徒歩分', 'データソース', '最終確認日',
] as const;
export const MAX_ROWS = 500;

export type ImportRow = {
  line: number;
  errors: string[];
  name: string;
  prefectureId: number;
  /** 入力があった項目だけを持つ（snapshot と同じキー） */
  basic: Values;
  hours: Values;
  price: Values;
  parking: Values;
};

const field = (col: string, label: string, type: Field['type'] = 'text', options?: [string, string][]): Field => ({ col, label, type, ...(options ? { options } : {}) });
const BASIC_COLUMNS: [string, Field][] = [
  ['店舗名', field('name', '店舗名')], ['ふりがな', field('name_kana', 'ふりがな')], ['市区町村', field('municipality', '市区町村')],
  ['住所', field('address', '住所')], ['電話番号', field('phone', '電話番号')], ['緯度', field('lat', '緯度', 'float')], ['経度', field('lng', '経度', 'float')],
  ['区分', field('category', '区分', 'select', CATEGORY)], ['運営主体', field('operator_type', '運営主体', 'select', OPERATOR)],
  ['データソース', field('data_source', 'データソース')], ['最終確認日', field('last_verified_at', '最終確認日', 'date')],
];
const PRICE_COLUMNS = [['平日大人', 'weekday.adult'], ['平日中人', 'weekday.child'], ['平日小人', 'weekday.infant'], ['土日祝大人', 'holiday.adult'], ['土日祝中人', 'holiday.child'], ['土日祝小人', 'holiday.infant']] as const;

export function readImport(text: string, prefectures: { id: number; name: string }[]): { rows: ImportRow[]; error: string | null } {
  const [header, ...body] = parseCsv(text);
  const fail = (error: string) => ({ rows: [], error });
  if (!header) return fail('CSV が空です');
  const col = new Map(header.map((h, i) => [h.trim(), i]));
  const missing = ['店舗名', 'ふりがな', '都道府県', '市区町村', 'データソース'].filter((h) => !col.has(h));
  if (missing.length) return fail(`見出しがありません：${missing.join('、')}`);
  if (body.length > MAX_ROWS) return fail(`一度に取り込めるのは ${MAX_ROWS} 行までです`);

  const rows = body.map((cells, i): ImportRow => {
    const get = (h: string) => (col.has(h) ? (cells[col.get(h)!] ?? '').trim() : '');
    const errors: string[] = [];
    const basic: Values = {};
    for (const [h, f] of BASIC_COLUMNS) {
      let input = get(h);
      if (f.options) input = f.options.find(([, label]) => label === input)?.[0] ?? input;
      if (f.type === 'date') input = input.replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
      const value = parseField(f, input, errors);
      if (value !== null) basic[`sento.${f.col}`] = value;
    }
    for (const h of ['店舗名', 'ふりがな', '市区町村', 'データソース']) if (!get(h)) errors.push(`${h}は必須です`);
    const prefectureId = prefectures.find((p) => p.name === get('都道府県'))?.id ?? 0;
    if (!prefectureId) errors.push('都道府県名が正しくありません');

    const hours: Values = {};
    const range = (a: string, b: string): string | null => {
      if (!get(a) && !get(b)) return null;
      const open = parseTime(get(a));
      const close = parseTime(get(b));
      if (!open || !close) { errors.push(`${a}・${b}は 15:00 の形式で両方入力してください`); return null; }
      return `${open}-${close}`;
    };
    const wd = range('平日開店', '平日閉店');
    const we = range('土日祝開店', '土日祝閉店');
    const closedText = get('定休日');
    // 「第3水曜」のような週以外の定休は、文字だけを残す
    const closed = closedText.includes('第') ? [] : closedText.split(/[・、,／/\s]+/).map((t) => WEEKDAYS.indexOf(t.charAt(0))).filter((w) => w >= 0);
    if (closedText) hours['sento.closed_days'] = closedText;
    if (wd || we) {
      for (let w = 0; w <= 6; w++) {
        const value = closed.includes(w) ? 'closed' : w === 0 || w === 6 ? (we ?? wd) : (wd ?? we);
        hours[`hours.${w}`] = value;
      }
    }

    const price: Values = {};
    for (const [h, key] of PRICE_COLUMNS) {
      const value = parseField(field(key, h, 'int'), get(h), errors);
      if (value !== null) price[`price.${key}`] = value;
    }
    for (const p of ['weekday', 'holiday']) {
      if (Object.keys(price).some((k) => k.startsWith(`price.${p}.`)) && price[`price.${p}.adult`] === undefined) errors.push('料金は大人の金額から入力してください');
    }

    const parking: Values = {};
    if (get('最寄り駅')) parking['parking.nearest_station'] = get('最寄り駅');
    const walk = parseField(field('walk', '駅徒歩分', 'int'), get('駅徒歩分'), errors);
    if (walk !== null) parking['parking.walk_minutes_from_station'] = walk;

    return { line: i + 2, errors, name: get('店舗名'), prefectureId, basic, hours, price, parking };
  });
  return { rows, error: null };
}

export type Existing = { id: string; prefecture_id: number; name: string; address: string | null; phone: string | null; lat: number | null; lng: number | null };
export type Duplicate = { id: string | null; name: string; reasons: string[] };

const plain = (s: unknown) => String(s ?? '').normalize('NFKC').replace(/\s/g, '').replace(/丁目|番地|番|[‐‑–—―ー−]/g, '-').replace(/号$/, '');
const digits = (s: unknown) => { const d = String(s ?? '').normalize('NFKC'); return /[xX]/.test(d) ? d : d.replace(/\D/g, ''); };

/** 同じ県で、名前・電話・住所が同じか、50m 以内の銭湯を重複候補にする */
export function findDuplicates(row: ImportRow, existing: Existing[]): Duplicate[] {
  const b = row.basic;
  return existing.filter((e) => e.prefecture_id === row.prefectureId).flatMap((e) => {
    const reasons: string[] = [];
    if (plain(e.name) === plain(b['sento.name'])) reasons.push('名前が同じ');
    if (b['sento.phone'] && digits(e.phone) === digits(b['sento.phone'])) reasons.push('電話番号が同じ');
    if (b['sento.address'] && plain(e.address) === plain(b['sento.address'])) reasons.push('住所が同じ');
    if (e.lat != null && e.lng != null && typeof b['sento.lat'] === 'number' && typeof b['sento.lng'] === 'number' &&
      distanceKm([e.lat, e.lng], [b['sento.lat'], b['sento.lng']]) < 0.05) reasons.push('場所が近い');
    return reasons.length ? [{ id: e.id, name: e.name, reasons }] : [];
  });
}
