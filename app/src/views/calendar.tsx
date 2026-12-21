import type { FC } from 'hono/jsx';
import { addDays, weekdayOf } from '../lib/hours';
import type { EventRow } from '../lib/sento';

const CATS = {
  sauna: { label: 'サウナ', bg: '#F7DDD6', fg: '#8E2F1C', bar: '#C1442C' },
  season: { label: '季節湯', bg: '#D5EBE7', fg: '#13504A', bar: '#1D6660' },
  workshop: { label: '体験・講座', bg: '#F5E4C4', fg: '#7A4E0E', bar: '#8F5A12' },
  special: { label: '特別営業・催し', bg: '#E6DEEC', fg: '#51405F', bar: '#6C5B7B' },
} as const;
export const DOW = ['日', '月', '火', '水', '木', '金', '土'];
const LANES = 3;

type Ev = EventRow & { end: string; label: string };

export const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const jp = (d: string) => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日（${DOW[weekdayOf(d)]}）`;

function when(e: Ev): string {
  const time = e.start_time ? `${e.start_time}〜${e.end_time ?? ''}` : '終日';
  return e.end === e.event_date ? `${jp(e.event_date)} ${time}` : `${jp(e.event_date)}〜${jp(e.end)} ${time}${e.start_time ? '（毎日）' : ''}`;
}
const reservation = (e: Ev) => (e.reservation_required ? `予約制${e.reservation_note ? `（${e.reservation_note}）` : ''}` : '予約不要');

/** 臨時休業日に重なるイベントは、タイトルに表示する（中止はオーナーが判断する） */
export function withClosures(events: EventRow[], closures: string[]): Ev[] {
  return events.map((e) => {
    const end = e.event_end_date ?? e.event_date;
    const hit = closures.filter((d) => d >= e.event_date && d <= end);
    const prefix = hit.length ? `【${end !== e.event_date ? `${hit.map(md).join('、')}は` : ''}臨時休業】` : '';
    return { ...e, end, label: prefix + e.title };
  });
}

/** 週の中の予定を、重ならない段に割り当てる */
export function layoutWeek(events: Ev[], first: string, last: string) {
  const laneEnd: number[] = [];
  return events
    .filter((e) => e.end >= first && e.event_date <= last)
    .map((e) => ({
      e,
      sc: weekdayOf(e.event_date > first ? e.event_date : first),
      ec: weekdayOf(e.end < last ? e.end : last),
      contL: e.event_date < first,
      contR: e.end > last,
    }))
    .sort((a, b) => a.sc - b.sc || b.ec - b.sc - (a.ec - a.sc))
    .map((g) => {
      let lane = 0;
      while (laneEnd[lane] !== undefined && laneEnd[lane]! >= g.sc) lane++;
      laneEnd[lane] = g.ec;
      return { ...g, lane };
    });
}

const Pill: FC<{ e: Ev }> = ({ e }) => (
  <>
    <span class="pill" style={`background:${CATS[e.category].bg};color:${CATS[e.category].fg}`}>{CATS[e.category].label}</span>
    {e.status === 'cancelled' ? <span class="pill" style="background:#EBE7DE;color:#6F6A5C">中止</span> : null}
  </>
);

export const Calendar: FC<{ events: Ev[]; month: string; today: string; name: string; tel: string | null }> = ({ events, month, today, name, tel }) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = `${month}-01`;
  const last = addDays(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), -1);
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  const weeks: string[][] = [];
  for (let d = addDays(first, -weekdayOf(first)); d <= last; d = addDays(d, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
  }
  const inMonth = events.filter((e) => e.end >= first && e.event_date <= last);

  return (
    <section id="events">
      <div>
        <div class="eyebrow">EVENT</div>
        <h2>イベントカレンダー</h2>
        <p>{name}のイベントです。予定を押すと詳細が表示されます。</p>
      </div>
      <div class="box cal pad" style="overflow:visible">
        <div class="monthnav">
          <a href={`?month=${shift(-1)}#events`} aria-label="前の月">‹</a>
          <b class="mincho">{y}年{m}月</b>
          <a href={`?month=${shift(1)}#events`} aria-label="次の月">›</a>
        </div>
        <div class="dow">{DOW.map((w) => <div>{w}</div>)}</div>
        {weeks.map((days) => {
          const inside = days.filter((d) => d.startsWith(month));
          const segs = layoutWeek(events, inside[0]!, inside[inside.length - 1]!);
          return (
            <div class="week">
              {days.map((d, i) => (
                <div class={d === today ? 'day-cell today' : 'day-cell'} style={`grid-column:${i + 1}`}>
                  {d.startsWith(month) ? <span>{Number(d.slice(8))}</span> : null}
                </div>
              ))}
              {segs.filter((g) => g.lane < LANES).map((g) => {
                const c = CATS[g.e.category];
                const cancelled = g.e.status === 'cancelled';
                return (
                  <a
                    href={`#ev-${g.e.id}`}
                    class={['bar', g.contL ? 'cont-l' : '', g.contR ? 'cont-r' : '', cancelled ? 'cancelled' : ''].filter(Boolean).join(' ')}
                    style={`grid-column:${g.sc + 1} / ${g.ec + 2};grid-row:${g.lane + 2};${cancelled ? `background:#fff;color:${c.fg}` : `background:${c.bar}`}`}
                  >
                    <span class="label"><b>{g.contL ? '' : (g.e.start_time ?? '終日')}</b> {g.e.label}</span>
                    <span class={g.sc >= 4 ? 'tip right' : 'tip'} role="tooltip">
                      <span><Pill e={g.e} /></span>
                      <span class="mincho"><b>{g.e.label}</b></span>
                      <span>日時　{when(g.e)}</span>
                      <span>料金　{g.e.fee_text ?? '—'}</span>
                      <span>予約　{reservation(g.e)}</span>
                      <span>{g.e.detail}</span>
                    </span>
                  </a>
                );
              })}
              {days.map((_, c) => {
                const n = segs.filter((g) => g.lane >= LANES && g.sc <= c && g.ec >= c).length;
                return n ? <span class="more" style={`grid-column:${c + 1};grid-row:${LANES + 2}`}>他{n}件</span> : null;
              })}
            </div>
          );
        })}
        <div class="tags">
          {Object.values(CATS).map((c) => <span class="tag"><span style={`color:${c.bar}`}>●</span> {c.label}</span>)}
        </div>
      </div>

      {inMonth.map((e) => (
        <div class="detail box pad" id={`ev-${e.id}`}>
          <Pill e={e} />
          <h3>{e.label}</h3>
          <p>日時　{when(e)}<br />料金　{e.fee_text ?? '—'}<br />予約　{reservation(e)}</p>
          <p>{e.detail}</p>
          {tel ? <a href={tel}>電話する</a> : null}
        </div>
      ))}

      <div class="box evlist">
        <h3 style="margin:0;padding:16px 20px;font-size:17px">{m}月のイベント一覧</h3>
        {inMonth.length === 0 ? <div class="note">この月に登録されたイベントはありません。</div> : null}
        {inMonth.map((e) => (
          <a href={`#ev-${e.id}`}>
            <span class="d">{e.end === e.event_date ? `${md(e.event_date)}（${DOW[weekdayOf(e.event_date)]}）` : `${md(e.event_date)}〜${md(e.end)}`}</span>
            <span class="t">{e.label}</span>
            <Pill e={e} />
          </a>
        ))}
      </div>
    </section>
  );
};
