// 検索サイト（全国の一覧・都道府県ページ）のデータ
import { addDays, isHolidayKind, judge, type Clock, type HoursRow, type Status } from './hours.ts';

export type PrefectureRow = { id: number; name: string; region: string; is_published: number; sento_count: number };

export async function loadPrefectures(db: D1Database): Promise<PrefectureRow[]> {
  const { results } = await db.prepare(
    `SELECT p.id, p.name, p.region, p.is_published, COUNT(s.id) AS sento_count
       FROM prefectures p
       LEFT JOIN sento s ON s.prefecture_id = p.id AND s.status = 'published'
      GROUP BY p.id
      ORDER BY p.id`,
  ).all<PrefectureRow>();
  return results;
}

export type ListRow = {
  id: string; name: string; municipality: string; lat: number; lng: number; category: 'sento' | 'super_sento';
  operator_type: 'private' | 'public'; hours_mode: 'grouped' | 'daily'; adult_price: number;
  weekday_adult: number | null; holiday_adult: number | null;
  sauna: number; cold: number; outdoor: number; parking: number | null; walk: number | null; towel: number | null;
};
export type ListData = {
  rows: ListRow[];
  hours: (HoursRow & { sento_id: string })[];
  closures: { sento_id: string; date: string }[];
  holidays: { date: string; name: string }[];
};

/** 公開中の銭湯だけを読む（閉店・確認中は出さない） */
export async function loadList(db: D1Database, prefectureId: number, today: string): Promise<ListData> {
  const yesterday = addDays(today, -1);
  const all = async <T>(sql: string, ...args: (string | number)[]) => (await db.prepare(sql).bind(...args).all<T>()).results;
  const OF_PREF = `JOIN sento s ON s.id = t.sento_id WHERE s.prefecture_id = ? AND s.status = 'published'`;
  const [rows, hours, closures, holidays] = await Promise.all([
    all<ListRow>(
      `SELECT s.id, s.name, s.municipality, s.lat, s.lng, s.category, s.operator_type, s.hours_mode, s.adult_price,
              (SELECT adult FROM price_plans WHERE sento_id = s.id AND plan_type = 'weekday') AS weekday_adult,
              (SELECT adult FROM price_plans WHERE sento_id = s.id AND plan_type = 'holiday') AS holiday_adult,
              EXISTS (SELECT 1 FROM sauna_facilities WHERE sento_id = s.id AND has_sauna = 1) AS sauna,
              EXISTS (SELECT 1 FROM cold_bath_facilities WHERE sento_id = s.id AND has_cold_bath = 1) AS cold,
              EXISTS (SELECT 1 FROM sento_bath_types x JOIN bath_types b ON b.id = x.bath_type_id
                       WHERE x.sento_id = s.id AND b.name = '露天風呂') AS outdoor,
              p.has_parking AS parking, p.walk_minutes_from_station AS walk, r.towel_rental AS towel
         FROM sento s
         LEFT JOIN parking p ON p.sento_id = s.id
         LEFT JOIN rental_amenities r ON r.sento_id = s.id
        WHERE s.prefecture_id = ? AND s.status = 'published'`, prefectureId),
    all<HoursRow & { sento_id: string }>(`SELECT t.* FROM business_hours t ${OF_PREF}`, prefectureId),
    all<{ sento_id: string; date: string }>(
      `SELECT t.sento_id, t.date FROM temporary_closures t ${OF_PREF} AND t.date IN (?, ?)`, prefectureId, yesterday, today),
    all<{ date: string; name: string }>('SELECT date, name FROM holidays WHERE date IN (?, ?)', yesterday, today),
  ]);
  return { rows, hours, closures, holidays };
}

export type Card = {
  id: string; name: string; municipality: string; lat: number; lng: number; isSuper: boolean;
  status: Status; open: boolean; hours: string; price: number; closeAt: number; walk: number | null;
  sauna: boolean; cold: boolean; outdoor: boolean; parking: boolean; towel: boolean; late: boolean; pub: boolean;
};

/** 公開ページと同じ判定で、一覧のカードを作る */
export function toCards(data: ListData, clock: Clock): Card[] {
  const holidays = new Map(data.holidays.map((h) => [h.date, h.name]));
  const weekend = isHolidayKind(clock.date, holidays);
  return data.rows.map((r) => {
    const { status, today } = judge(clock, {
      rows: data.hours.filter((h) => h.sento_id === r.id),
      mode: r.hours_mode,
      holidays,
      temporaryClosures: new Set(data.closures.filter((c) => c.sento_id === r.id).map((c) => c.date)),
    });
    let closeAt = 0;
    if (today) {
      const minutes = (t: string) => Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]);
      closeAt = minutes(today.close);
      if (closeAt <= minutes(today.open)) closeAt += 1440;
    }
    return {
      id: r.id, name: r.name, municipality: r.municipality, lat: r.lat, lng: r.lng, isSuper: r.category === 'super_sento',
      status, open: status === 'open',
      hours: status === 'temporary' ? '臨時休業' : status === 'unknown' ? '営業時間は未登録' : today ? `${today.open}〜${today.close}` : '本日定休日',
      price: (weekend ? r.holiday_adult : r.weekday_adult) ?? r.adult_price,
      closeAt, walk: r.walk,
      sauna: !!r.sauna, cold: !!r.cold, outdoor: !!r.outdoor, parking: !!r.parking, towel: !!r.towel,
      late: closeAt >= 25 * 60, pub: r.operator_type === 'public',
    };
  });
}
