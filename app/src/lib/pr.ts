// PR枠（都道府県ページの広告）。1県で同じ日に掲載できるのは3店舗まで
import { all, insert } from '../admin/data';
import { iso } from '../admin/auth';

export const PR_LIMIT = 3;
/** PC版は先頭の2店舗、モバイル版のバナーは3店舗まで */
export const PR_PC = 2;

export type PrSlot = { id: string; prefecture_id: number; sento_id: string; start_date: string; end_date: string; sort_order: number };

/** その日に掲載中の枠。1年目（有料の開始日より前）は出さない */
export const loadPrSlots = (db: D1Database, prefectureId: number, today: string) =>
  all<PrSlot>(db,
    `SELECT p.* FROM pr_slots p JOIN sento s ON s.id = p.sento_id
      WHERE p.prefecture_id = ? AND p.start_date <= ? AND p.end_date >= ? AND s.status = 'published'
        AND ? >= (SELECT paid_start_date FROM service_settings WHERE id = 1) ORDER BY p.sort_order, p.created_at LIMIT ${PR_LIMIT}`,
    prefectureId, today, today, today);

/** 期間のどの日にも、すでに PR_LIMIT 店舗が入っていないか。入っていれば、その日付を返す */
export async function firstFullDay(db: D1Database, prefectureId: number, start: string, end: string): Promise<string | null> {
  const slots = await all<{ start_date: string; end_date: string }>(db,
    'SELECT start_date, end_date FROM pr_slots WHERE prefecture_id = ? AND start_date <= ? AND end_date >= ?', prefectureId, end, start);
  // 混み具合が変わるのは、新しい期間の初日と、既存の枠が始まる日だけ
  const days = [start, ...slots.map((s) => s.start_date).filter((d) => d > start && d <= end)].sort();
  return days.find((d) => slots.filter((s) => s.start_date <= d && s.end_date >= d).length >= PR_LIMIT) ?? null;
}

export async function addPrSlot(db: D1Database, row: { prefecture_id: number; sento_id: string; start_date: string; end_date: string; sort_order: number }) {
  await insert(db, 'pr_slots', [{ id: crypto.randomUUID(), ...row, created_at: iso() }]).run();
}
