// 営業中の判定。DB にも画面にも依存しない純粋な関数だけを置く。
export type HoursRow = { weekday: number; open_time: string | null; close_time: string | null; is_closed: number };
export type HoursInput = {
  rows: HoursRow[];
  mode: 'grouped' | 'daily';
  holidays: ReadonlyMap<string, string>;
  temporaryClosures: ReadonlySet<string>;
};
export type Clock = { date: string; minutes: number };
export type Status = 'open' | 'outside' | 'closed' | 'temporary' | 'unknown';
export type Range = { open: string; close: string };

const HOLIDAY = 7;

/** 日本時間の日付と、0時からの分 */
export function jstClock(now: Date): Clock {
  const d = new Date(now.getTime() + 9 * 3600_000);
  return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** 0=日〜6=土 */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 土日・祝日・振替休日 */
export function isHolidayKind(date: string, holidays: ReadonlyMap<string, string>): boolean {
  const w = weekdayOf(date);
  return w === 0 || w === 6 || holidays.has(date);
}

const minutesOf = (t: string): number => {
  const [h, m] = t.split(':').map(Number);
  return h! * 60 + m!;
};

export const rangeOf = (row: HoursRow | undefined): Range | null =>
  row && !row.is_closed && row.open_time && row.close_time ? { open: row.open_time, close: row.close_time } : null;

/**
 * その日の営業時間。休みの日は null（臨時休業は含めない）。
 * 祝日の行があれば最優先。なければ曜日の行で営業か休みかを決める。
 * まとめ入力の店は、祝日に営業するなら土日祝の時間を使う。
 */
export function rangeOn(date: string, input: HoursInput): Range | null {
  const holiday = input.holidays.has(date);
  const row = (w: number) => input.rows.find((r) => r.weekday === w);
  if (holiday) {
    const special = row(HOLIDAY);
    if (special) return rangeOf(special);
  }
  const range = rangeOf(row(weekdayOf(date)));
  if (range && holiday && input.mode === 'grouped') return rangeOf(row(6)) ?? rangeOf(row(0)) ?? range;
  return range;
}

/** 開店と閉店を分で返す。閉店が開店以前なら翌日とみなす */
function span(r: Range): [number, number] {
  const a = minutesOf(r.open);
  let b = minutesOf(r.close);
  if (b <= a) b += 1440;
  return [a, b];
}

export function judge(clock: Clock, input: HoursInput): { status: Status; today: Range | null } {
  if (input.temporaryClosures.has(clock.date)) return { status: 'temporary', today: null };
  if (!input.rows.length) return { status: 'unknown', today: null };

  const today = rangeOn(clock.date, input);
  if (today) {
    const [a, b] = span(today);
    if (clock.minutes >= a && clock.minutes < b) return { status: 'open', today };
  }
  // 前日の営業が深夜0時をまたいで続いている場合
  const prevDate = addDays(clock.date, -1);
  const prev = input.temporaryClosures.has(prevDate) ? null : rangeOn(prevDate, input);
  if (prev && clock.minutes + 1440 < span(prev)[1]) return { status: 'open', today };

  return { status: today ? 'outside' : 'closed', today };
}
