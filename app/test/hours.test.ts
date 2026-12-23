import { describe, expect, it } from 'vitest';
import { parseTime } from '../src/admin/fields';
import { jstClock, judge, type HoursInput, type HoursRow } from '../src/lib/hours';

// 平日 15:00〜25:00、土日 14:00〜24:00、月曜定休
const rows: HoursRow[] = [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
  const [open_time, close_time] = weekday === 0 || weekday === 6 ? ['14:00', '24:00'] : ['15:00', '25:00'];
  return { weekday, open_time, close_time, is_closed: weekday === 1 ? 1 : 0 };
});
const base: HoursInput = {
  rows, mode: 'grouped',
  holidays: new Map([['2027-01-01', '元日'], ['2027-01-11', '成人の日']]),
  temporaryClosures: new Set(),
};
const at = (date: string, time: string, over: Partial<HoursInput> = {}) => {
  const [h, m] = time.split(':').map(Number);
  return judge({ date, minutes: h! * 60 + m! }, { ...base, ...over });
};

describe('営業中の判定', () => {
  // 2026-12-18 は金曜日
  it('開店時刻から営業中、開店前は時間外', () => {
    expect(at('2026-12-18', '14:59').status).toBe('outside');
    expect(at('2026-12-18', '15:00').status).toBe('open');
  });
  it('閉店時刻ちょうどは時間外', () => {
    expect(at('2026-12-19', '23:59').status).toBe('open');
    expect(at('2026-12-19', '24:00').status).toBe('outside');
  });
  it('定休日', () => expect(at('2026-12-21', '18:00').status).toBe('closed'));
  it('臨時休業日は営業時間より優先する', () => {
    expect(at('2026-12-18', '18:00', { temporaryClosures: new Set(['2026-12-18']) }).status).toBe('temporary');
  });
  it('深夜0時をまたぐ営業は、翌日も閉店まで営業中', () => {
    expect(at('2026-12-19', '00:30').status).toBe('open');
    expect(at('2026-12-19', '01:00').status).toBe('outside');
  });
  it('定休日の深夜でも、前日の営業が続いていれば営業中', () => {
    // 2026-12-28（月）は定休。前日の日曜を 26:00 閉店にする
    const late = rows.map((r) => (r.weekday === 0 ? { ...r, close_time: '26:00' } : r));
    expect(at('2026-12-28', '01:30', { rows: late }).status).toBe('open');
    expect(at('2026-12-28', '02:00', { rows: late }).status).toBe('closed');
  });
  it('翌朝9時（33:00）まで営業する店は、翌朝8時台も営業中', () => {
    const long = rows.map((r) => ({ ...r, open_time: '10:00', close_time: '33:00', is_closed: 0 }));
    expect(at('2026-12-19', '08:30', { rows: long }).status).toBe('open');
    expect(at('2026-12-19', '09:00', { rows: long }).status).toBe('outside');
  });
  it('閉店時刻が開店時刻より前なら、翌日の時刻とみなす', () => {
    const wrap = rows.map((r) => ({ ...r, close_time: '01:00' }));
    expect(at('2026-12-18', '23:00', { rows: wrap }).status).toBe('open');
    expect(at('2026-12-19', '00:30', { rows: wrap }).status).toBe('open');
  });
  it('前日が臨時休業なら、深夜は営業中にしない', () => {
    expect(at('2026-12-19', '00:30', { temporaryClosures: new Set(['2026-12-18']) }).status).toBe('outside');
  });
  it('祝日の行がない店は曜日どおりに休み、営業する日は土日祝の時間', () => {
    expect(at('2027-01-11', '18:00').status).toBe('closed'); // 祝日の月曜
    expect(at('2027-01-01', '14:30').today).toEqual({ open: '14:00', close: '24:00' }); // 祝日の金曜
  });
  it('曜日ごとの店は、祝日も曜日の時間', () => {
    expect(at('2027-01-01', '14:30', { mode: 'daily' }).today).toEqual({ open: '15:00', close: '25:00' });
  });
  it('祝日の行があれば、定休日の曜日でも営業する', () => {
    const special = [...rows, { weekday: 7, open_time: '10:00', close_time: '20:00', is_closed: 0 }];
    expect(at('2027-01-11', '12:00', { rows: special }).status).toBe('open');
  });
  it('日本時間に直す', () => {
    expect(jstClock(new Date('2026-12-17T16:30:00Z'))).toEqual({ date: '2026-12-18', minutes: 90 });
  });
});

describe('営業時間の入力', () => {
  it('24時を超える時刻は、36:00 まで入力できる', () => {
    expect(parseTime('26:00')).toBe('26:00');
    expect(parseTime('33:00')).toBe('33:00');
    expect(parseTime('36:00')).toBe('36:00');
    expect(parseTime('37:00')).toBeNull();
    expect(parseTime('9:5')).toBeNull();
  });
});
