// 銭湯の情報を「キー → 値」の形で読み書きし、変更を update_logs に残す。
// 読み書きと取り消しが同じ形を使うので、項目を増やしても取り消しは自動で効く。
import { iso } from './auth';
import { BASIC, COLD_FIELDS, GENDERS, PLANS, PRICE_FIELDS, SAUNA_FIELDS, SAUNA_TYPES, SEASON_FIELDS, SINGLE, labelOf, type Value, type Values } from './fields';

export type Kind = 'basic' | 'hours' | 'price' | 'facility';
export type Actor = { type: 'staff' | 'owner'; id: string } | { type: 'import'; id: null };
type Row = Record<string, Value>;

export const all = async <T = Row>(db: D1Database, sql: string, ...args: Value[]): Promise<T[]> =>
  (await db.prepare(sql).bind(...args).all<T>()).results;

/** 複数行を1文で入れる（無料プランは1回の処理で使える D1 のクエリ数が少ないため） */
export function insert(db: D1Database, table: string, rows: Row[]): D1PreparedStatement {
  const cols = Object.keys(rows[0]!);
  return db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) SELECT ${cols.map((c) => `json_extract(value, '$.${c}')`).join(', ')} FROM json_each(?)`)
    .bind(JSON.stringify(rows));
}

const childTables = SINGLE.map((s) => s.table);

export async function snapshot(db: D1Database, id: string, kind: Kind): Promise<Values> {
  const [sento] = await all(db, 'SELECT * FROM sento WHERE id = ?', id);
  if (!sento) throw new Error('銭湯が見つかりません');
  const of = (table: string) => all(db, `SELECT * FROM ${table} WHERE sento_id = ?`, id);
  const v: Values = {};

  if (kind === 'basic') {
    for (const x of BASIC) v[`sento.${x.col}`] = sento[x.col] ?? null;
  } else if (kind === 'hours') {
    v['sento.hours_mode'] = sento.hours_mode ?? 'grouped';
    v['sento.closed_days'] = sento.closed_days ?? null;
    const rows = await of('business_hours');
    for (let w = 0; w <= 7; w++) {
      const r = rows.find((x) => x.weekday === w);
      v[`hours.${w}`] = !r ? null : r.is_closed || !r.open_time || !r.close_time ? 'closed' : `${r.open_time}-${r.close_time}`;
    }
    const temp = await all(db, 'SELECT date FROM temporary_closures WHERE sento_id = ? ORDER BY date', id);
    v.temporary = temp.map((t) => t.date).join(',') || null;
  } else if (kind === 'price') {
    const rows = await of('price_plans');
    for (const [p] of PLANS) {
      const r = rows.find((x) => x.plan_type === p);
      for (const x of [...PRICE_FIELDS, ...(p === 'season' ? SEASON_FIELDS : [])]) v[`price.${p}.${x.col}`] = r?.[x.col] ?? null;
    }
  } else {
    const [sauna, cold, baths, methods, ...singles] = await Promise.all([
      of('sauna_facilities'), of('cold_bath_facilities'), of('sento_bath_types'), of('sento_payment_methods'), ...childTables.map(of),
    ]);
    for (const [g] of GENDERS) {
      for (const [t] of SAUNA_TYPES) {
        const r = sauna!.find((x) => x.gender === g && x.sauna_type === t);
        for (const x of SAUNA_FIELDS) v[`sauna.${g}.${t}.${x.col}`] = r?.[x.col] ?? null;
      }
      const r = cold!.find((x) => x.gender === g);
      for (const x of COLD_FIELDS) v[`cold.${g}.${x.col}`] = r?.[x.col] ?? null;
    }
    SINGLE.forEach((s, i) => { for (const x of s.fields) v[`${s.table}.${x.col}`] = singles[i]![0]?.[x.col] ?? null; });
    const ids = (rows: Row[], col: string) => rows.map((r) => Number(r[col])).sort((a, b) => a - b).join(',') || null;
    v.bath_types = ids(baths!, 'bath_type_id');
    v.payment_methods = ids(methods!, 'payment_method_id');
  }
  return v;
}

/** prefix の付いた値を1行にする。全部空なら null */
function pick(v: Values, prefix: string, cols: string[]): Row | null {
  const row: Row = {};
  for (const c of cols) row[c] = v[`${prefix}.${c}`] ?? null;
  return Object.values(row).every((x) => x === null) ? null : row;
}
const list = (v: Value | undefined): string[] => (v ? String(v).split(',') : []);

/** snapshot と同じ形の値で、その区分の行を書き直す文を作る */
export function write(db: D1Database, id: string, kind: Kind, v: Values): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  const setSento = (cols: Row) => {
    const keys = Object.keys(cols);
    out.push(db.prepare(`UPDATE sento SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...keys.map((k) => cols[k]!), iso(), id));
  };
  const replace = (table: string, rows: Row[]) => {
    out.push(db.prepare(`DELETE FROM ${table} WHERE sento_id = ?`).bind(id));
    if (rows.length) out.push(insert(db, table, rows.map((r) => ({ sento_id: id, ...r }))));
  };

  if (kind === 'basic') {
    setSento(Object.fromEntries(BASIC.map((x) => [x.col, v[`sento.${x.col}`] ?? null])));
  } else if (kind === 'hours') {
    setSento({ hours_mode: v['sento.hours_mode'] ?? 'grouped', closed_days: v['sento.closed_days'] ?? null });
    const hours: Row[] = [];
    for (let w = 0; w <= 7; w++) {
      const h = v[`hours.${w}`];
      if (h == null) continue;
      const [open, close] = h === 'closed' ? [null, null] : String(h).split('-');
      hours.push({ weekday: w, open_time: open ?? null, close_time: close ?? null, is_closed: h === 'closed' ? 1 : 0 });
    }
    replace('business_hours', hours);
    replace('temporary_closures', list(v.temporary).map((date) => ({ date, created_at: iso() })));
  } else if (kind === 'price') {
    const rows: Row[] = [];
    for (const [p] of PLANS) {
      const r = pick(v, `price.${p}`, ['adult', 'child', 'infant', 'season_name', 'season_period']);
      if (r?.adult != null) rows.push({ plan_type: p, ...r });
    }
    replace('price_plans', rows);
    setSento({ adult_price: v['price.weekday.adult'] ?? null });
  } else {
    const saunas: Row[] = [];
    const colds: Row[] = [];
    for (const [g] of GENDERS) {
      for (const [t] of SAUNA_TYPES) {
        const r = pick(v, `sauna.${g}.${t}`, SAUNA_FIELDS.map((x) => x.col));
        if (r) saunas.push({ gender: g, sauna_type: t, ...r, has_sauna: r.has_sauna ?? 0, has_loyly: r.has_loyly ?? 0 });
      }
      const r = pick(v, `cold.${g}`, COLD_FIELDS.map((x) => x.col));
      if (r) colds.push({ gender: g, ...r, has_cold_bath: r.has_cold_bath ?? 0 });
    }
    replace('sauna_facilities', saunas);
    replace('cold_bath_facilities', colds);
    for (const s of SINGLE) {
      const r = pick(v, s.table, s.fields.map((x) => x.col));
      replace(s.table, r ? [r] : []);
    }
    replace('sento_bath_types', list(v.bath_types).map((x) => ({ bath_type_id: Number(x) })));
    replace('sento_payment_methods', list(v.payment_methods).map((x) => ({ payment_method_id: Number(x) })));
    const fees = saunas.filter((s) => s.has_sauna && typeof s.extra_fee === 'number').map((s) => s.extra_fee as number);
    setSento({ sauna_extra_fee: fees.length ? Math.min(...fees) : null });
  }
  return out;
}

export const changedKeys = (before: Values, after: Values): string[] => Object.keys(after).filter((k) => (before[k] ?? null) !== (after[k] ?? null));

const show = (x: Value | undefined) => (x == null ? '未登録' : String(x).length > 40 ? `${String(x).slice(0, 40)}…` : String(x));

export function logRow(sentoId: string, kind: string, before: Values, after: Values, keys: string[], actor: Actor, summary?: string): Row {
  const only = (v: Values) => Object.fromEntries(keys.map((k) => [k, v[k] ?? null]));
  const text = summary ?? keys.map((k) => `${labelOf(k)}：${show(before[k])} → ${show(after[k])}`).join('、');
  // 店舗名・住所・区分の変更は、運営以外によるものに「要確認」を付ける
  const review = actor.type !== 'staff' && keys.some((k) => ['sento.name', 'sento.address', 'sento.category'].includes(k));
  return {
    id: crypto.randomUUID(), sento_id: sentoId, kind, summary: text.length > 500 ? `${text.slice(0, 500)}…` : text,
    actor_type: actor.type, actor_id: actor.id,
    before_value: summary ? null : JSON.stringify(only(before)), after_value: summary ? null : JSON.stringify(only(after)),
    needs_review: review ? 1 : 0, created_at: iso(),
  };
}

/** 変更があれば、書き込みと記録を1つのトランザクションで行う。before にないキーは変えない */
export async function save(db: D1Database, id: string, kind: Kind, next: Values, actor: Actor): Promise<boolean> {
  const before = await snapshot(db, id, kind);
  const after = { ...before, ...next };
  const keys = changedKeys(before, after);
  if (!keys.length) return false;
  const record = actor.type === 'owner' ? await mergeLog(db, id, kind, before, after, keys, actor) : [insert(db, 'update_logs', [logRow(id, kind, before, after, keys, actor)])];
  await db.batch([...write(db, id, kind, after), ...record]);
  return true;
}

/** 直前の記録が同じオーナーの未確認の変更なら、まとめる。元の値に戻ったら行を残さない */
async function mergeLog(db: D1Database, id: string, kind: Kind, before: Values, after: Values, keys: string[], actor: Actor) {
  const [last] = await all(db, 'SELECT * FROM update_logs WHERE sento_id = ? AND kind = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', id, kind);
  const same = last && last.actor_type === 'owner' && last.actor_id === actor.id && last.status === 'applied' && !last.reviewed_at && last.before_value &&
    keys.some((k) => k in (JSON.parse(String(last.after_value)) as Values));
  if (!same) return [insert(db, 'update_logs', [logRow(id, kind, before, after, keys, actor)])];
  const first = { ...before, ...(JSON.parse(String(last.before_value)) as Values) };
  const touched = [...new Set([...Object.keys(JSON.parse(String(last.after_value)) as Values), ...keys])];
  const final = changedKeys(first, Object.fromEntries(touched.map((k) => [k, after[k] ?? null])));
  const remove = db.prepare('DELETE FROM update_logs WHERE id = ?').bind(String(last.id));
  return final.length ? [remove, insert(db, 'update_logs', [logRow(id, kind, first, after, final, actor)])] : [remove];
}

/** 更新を元に戻す。その後に同じ項目が変わっていたら戻さない */
export async function revert(db: D1Database, logId: string): Promise<string | null> {
  const [log] = await all(db, 'SELECT * FROM update_logs WHERE id = ?', logId);
  if (!log || log.status !== 'applied' || !log.before_value || !log.after_value) return 'この更新は元に戻せません';
  const id = String(log.sento_id);
  const kind = log.kind as Kind;
  const before = JSON.parse(String(log.before_value)) as Values;
  const after = JSON.parse(String(log.after_value)) as Values;
  const current = await snapshot(db, id, kind);
  const moved = Object.keys(after).filter((k) => (current[k] ?? null) !== (after[k] ?? null));
  if (moved.length) return `その後に変更されているため戻せません（${moved.map(labelOf).join('、')}）`;
  try {
    await db.batch([
      ...write(db, id, kind, { ...current, ...before }),
      db.prepare(`UPDATE update_logs SET status = 'reverted', needs_review = 0 WHERE id = ?`).bind(logId),
    ]);
  } catch (e) {
    return friendly(e);
  }
  return null;
}

/** DB の制約違反を、画面に出す言葉にする */
export function friendly(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  if (m.includes('CHECK constraint') && m.includes('status')) return '公開するには、緯度・経度と平日の大人料金が必要です';
  if (m.includes('UNIQUE constraint')) return '同じ内容がすでに登録されています';
  if (m.includes('FOREIGN KEY')) return 'ほかのデータから使われているため、できません';
  throw e;
}
