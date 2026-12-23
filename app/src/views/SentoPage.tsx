import type { FC, PropsWithChildren } from 'hono/jsx';
import { raw } from 'hono/html';
import { isHolidayKind, judge, rangeOf, weekdayOf, type Clock, type HoursInput, type Range, type Status } from '../lib/hours';
import type { Row, SentoData } from '../lib/sento';
import { Calendar, DOW, md, withClosures } from './calendar';
import { JsonLd } from './jsonld';
import { CSS, THEMES } from './style';

const STATUS: Record<Status, string> = { open: '本日営業中', outside: '営業時間外', closed: '本日定休日', temporary: '臨時休業', unknown: '営業時間未登録' };
const SAUNAS = [['hot', '高温サウナ', '80〜100℃'], ['low', '低温サウナ', '50〜70℃'], ['mist', 'ミストサウナ', '40〜50℃']] as const;

const yen = (n: unknown) => (typeof n === 'number' ? `${n.toLocaleString('ja-JP')}円` : '—');
const hm = (r: Range | null) => (r ? `${r.open}〜${r.close}` : '休み');
const join = (...xs: unknown[]) => xs.filter(Boolean).join('・');

const Section: FC<PropsWithChildren<{ id: string; en: string; title: string }>> = ({ id, en, title, children }) => (
  <section id={id}>
    <div><div class="eyebrow">{en}</div><h2>{title}</h2></div>
    {children}
  </section>
);
const Card: FC<PropsWithChildren<{ title: string }>> = ({ title, children }) => (
  <div class="card"><h3>{title}</h3>{children}</div>
);

/** 営業時間の表。まとめ入力の店は平日・土日祝の2行、曜日ごとの店は月〜日の7行 */
function hoursTable(d: SentoData): [string, string][] {
  const of = (w: number) => rangeOf(d.hours.find((r) => r.weekday === w));
  const first = (days: number[]) => days.map(of).find((r) => r) ?? null;
  if (!d.hours.length) return [['営業時間', '未登録'], ['定休日', d.sento.closed_days ?? '未登録']];
  const rows: [string, string][] = d.sento.hours_mode === 'daily'
    ? [1, 2, 3, 4, 5, 6, 0].map((w) => [`${DOW[w]}曜`, hm(of(w))])
    : [['平日', hm(first([1, 2, 3, 4, 5]))], ['土日祝', hm(first([6, 0]))]];
  rows.push(['祝日', d.hours.some((r) => r.weekday === 7) ? hm(of(7)) : '曜日どおり'], ['定休日', d.sento.closed_days ?? 'なし']);
  return rows;
}

export const SentoPage: FC<{ data: SentoData; clock: Clock; month: string; origin: string }> = ({ data: d, clock, month, origin }) => {
  const s = d.sento;
  const theme = THEMES[s.theme_color];
  const input: HoursInput = { rows: d.hours, mode: s.hours_mode, holidays: d.holidays, temporaryClosures: new Set(d.closures) };
  const { status, today } = judge(clock, input);
  const shut = s.status === 'closed';
  const full = !d.limited;
  const unchecked = !s.owner_confirmed_at || d.limited;
  const weekend = isHolidayKind(clock.date, d.holidays);
  const price = (type: string) => d.prices.find((p) => p.plan_type === type);
  const season = price('season');
  const sauna = (type: string, gender: string) => d.saunas.find((x) => x.sauna_type === type && x.gender === gender && x.has_sauna);
  const cold = (gender: string) => d.colds.find((x) => x.gender === gender && x.has_cold_bath);
  const fees = d.saunas.filter((x) => x.has_sauna && typeof x.extra_fee === 'number').map((x) => x.extra_fee as number);
  const minFee = fees.length ? Math.min(...fees) : null;
  const am: Row = d.amenities ?? {};
  const pk: Row = d.parking ?? {};
  const rt: Row = d.rental ?? {};
  const ac: Row = d.access ?? {};
  const pay: Row = d.payment ?? {};
  const roof = { covered: '屋根あり', uncovered: '屋根なし', partial: '一部屋根あり' }[pk.roof_type as string];
  const parkingFee = pk.fee_type === 'free' ? '無料' : pk.fee_type === 'paid' ? (pk.fee_amount ?? '有料') : '';
  const tattoo = { allowed: '可', not_allowed: '不可', consult: '要相談' }[ac.tattoo_policy as string];
  const services = ([['has_cut_salon', 'cut_salon_price_from', 'カットサロン'], ['has_nail_salon', 'nail_salon_price_from', '爪切りサロン'], ['has_massage_service', 'massage_price_from', 'マッサージ']] as const)
    .filter(([has]) => am[has])
    .map(([, from, label]) => `${label}${typeof am[from] === 'number' ? `${yen(am[from])}〜` : ''}`);
  const others = [1, 2].filter((n) => am[`other_facility_${n}_name`]).map((n) => {
    const fee = am[`other_facility_${n}_fee`];
    return `${am[`other_facility_${n}_name`]}${fee === 0 ? '（無料）' : typeof fee === 'number' ? ` ${yen(fee)}` : ''}`;
  });
  const tags = [
    ...SAUNAS.filter(([t]) => sauna(t, 'male') || sauna(t, 'female')).map(([, label]) => label),
    ...(cold('male') || cold('female') ? ['水風呂'] : []),
    ...(pk.has_parking ? ['駐車場あり'] : []),
  ];
  const loyly = d.saunas.find((x) => x.has_sauna && x.has_loyly);
  const source = d.colds.find((x) => x.water_source)?.water_source;
  const station = pk.nearest_station ? `${pk.nearest_station}から徒歩${pk.walk_minutes_from_station ?? '—'}分` : '';
  const tel = s.phone ? `tel:${s.phone.replace(/-/g, '')}` : null;
  const map = s.lat != null && s.lng != null ? `https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=17/${s.lat}/${s.lng}` : null;
  const upcoming = d.closures.filter((x) => x >= clock.date);
  const statusBadge = <span class={status === 'open' && !shut ? 'status open' : 'status'}>{shut ? '閉店' : STATUS[status]}</span>;
  const todayText = status === 'temporary' ? '臨時休業' : status === 'unknown' ? '未登録' : today ? hm(today) : '本日定休日';

  const url = `${origin}/sento/${encodeURIComponent(s.id)}`;
  // 今日以降の公開中・中止のイベント（schema.org Event）
  const eventData = d.events
    .filter((e) => (e.event_end_date ?? e.event_date) >= clock.date)
    .map((e) => ({
      '@context': 'https://schema.org', '@type': 'Event', name: e.title,
      startDate: e.start_time ? `${e.event_date}T${e.start_time}:00+09:00` : e.event_date,
      endDate: e.event_end_date ?? e.event_date,
      eventStatus: e.status === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
      location: { '@type': 'Place', name: s.name, address: s.address },
      description: e.detail ?? undefined, url,
    }));

  return (
    <html lang="ja">
      <head>
        <meta charset="utf-8" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{s.name}｜銭湯ナビ（仮）</title>
        <link rel="canonical" href={url} />
        {eventData.length ? <JsonLd data={eventData} /> : null}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap" />
        <style>{raw(`:root{--accent:${theme.accent};--accent-ink:${theme.ink}}${CSS}`)}</style>
      </head>
      <body>
        {shut ? <div class="shut" role="alert">この銭湯は閉店しました。掲載しているのは閉店前の情報です。</div> : null}
        <header class="nav"><div class="wrap">
          <b class="mincho">{s.name}</b>
          <span class="m-only">{statusBadge}</span>
          <nav class="pc-only">
            {full && d.notices.length ? <a href="#news">お知らせ</a> : null}
            <a href="#hours">営業時間</a><a href="#equipment">設備</a><a href="#price">料金</a>
            {full ? <><a href="#photos">写真</a><a href="#events">イベント</a></> : null}
            <a href="#access">アクセス</a>
          </nav>
        </div></header>

        <div class="hero"><div class="wrap">
          {unchecked ? <div class="unchecked" role="note">お店の確認前の情報です</div> : null}
          <div class="tags pc-only">
            {statusBadge}
            {tags.map((t) => <span class="tag">{t}</span>)}
          </div>
          <div><h1>{s.name}</h1>{s.category === 'super_sento' ? <span class="badge">スーパー銭湯</span> : null}</div>
          <div>{s.address}{station ? ` ／ 最寄り駅から徒歩${pk.walk_minutes_from_station ?? '—'}分` : ''}</div>
          {tel ? <div class="m-only">電話：<a href={tel}><b>{s.phone}</b></a></div> : null}
          {full && s.description ? <div>{s.description}</div> : null}
        </div></div>

        <main class="wrap">
          {shut ? null : (
            <div class="quick"><div class="box">
              <div class="day">{md(clock.date)}（{DOW[weekdayOf(clock.date)]}{d.holidays.has(clock.date) ? `・${d.holidays.get(clock.date)}` : ''}）<span class="kind m-only">{weekend ? '土日祝' : '平日'}</span></div>
              <div><small>本日の営業時間</small><b>{todayText}</b></div>
              <div><small>定休日</small><b>{s.closed_days ?? (d.hours.length ? 'なし' : '未登録')}</b></div>
              <div><small>大人料金（{weekend ? '土日祝' : '平日'}）</small><b>{yen(price(weekend ? 'holiday' : 'weekday')?.adult)}</b></div>
              <div><small>サウナ追加料金（最安）</small><b>{!d.saunas.length ? '未登録' : minFee == null ? 'なし' : minFee === 0 ? '無料' : yen(minFee)}</b></div>
            </div></div>
          )}

          {full && d.notices.length ? (
            <Section id="news" en="NEWS" title="お知らせ">
              <div class="box news">
                {d.notices.map((n) => (
                  <div>
                    <small>{n.published_at.slice(0, 10)}</small>
                    {n.is_pinned ? <span class="tag">固定</span> : null}
                    <b>{n.title}</b>
                    {n.body ? <span style="flex-basis:100%">{n.body}</span> : null}
                  </div>
                ))}
              </div>
            </Section>
          ) : null}

          <Section id="equipment" en="EQUIPMENT" title="設備・サービス">
            <div class="box">
              <div class="sauna head"><span>サウナ</span><span class="m">男湯</span><span class="f">女湯</span></div>
              {!d.saunas.length ? <div class="note">サウナの情報はまだ登録されていません。</div> : SAUNAS.map(([type, label, range]) => (
                <div class="sauna">
                  <div><b>{label}</b><span class="range">{range}</span></div>
                  {(['male', 'female'] as const).map((g) => {
                    const x = sauna(type, g);
                    return (
                      <div class={g === 'male' ? 'm' : 'f'}>
                        {x ? (
                          <>
                            <span class="yes">あり</span>
                            {join(x.temperature_c != null && `${x.temperature_c}℃`, x.capacity != null && `定員${x.capacity}人`, typeof x.extra_fee === 'number' && x.extra_fee > 0 ? `追加${yen(x.extra_fee)}` : '追加料金なし')}
                          </>
                        ) : <span class="no">なし</span>}
                      </div>
                    );
                  })}
                </div>
              ))}
              {d.saunas.length ? <div class="note">ロウリュ：{loyly ? (loyly.loyly_schedule ?? '実施あり') : '実施なし'}</div> : null}
            </div>
            <div class="cards">
              <Card title="浴槽">
                <div>{d.baths.join('・') || '—'}</div>
                {d.onsen ? <div>天然温泉{d.onsen.source_name ? `（${d.onsen.source_name}）` : ''}</div> : null}
                {s.bath_note ? <div>{s.bath_note}</div> : null}
              </Card>
              <Card title="水風呂">
                {!d.colds.length ? '未登録' : <div class="split">
                  {(['male', 'female'] as const).map((g) => {
                    const x = cold(g);
                    return <div class={g === 'male' ? 'm' : 'f'}>{g === 'male' ? '男湯' : '女湯'}{x ? (x.temperature_c != null ? ` ${x.temperature_c}℃` : ' あり') : ' なし'}</div>;
                  })}
                </div>}
                {source === 'groundwater' ? '天然地下水' : source === 'chiller' ? 'チラー（人工冷却）' : ''}
              </Card>
              <Card title="休憩スペース">
                <div>{am.has_rest_area ? join(am.rest_area_type, am.totonoi_chair_count != null && `ととのいイス${am.totonoi_chair_count}脚`) || 'あり' : am.has_rest_area === 0 ? 'なし' : '未登録'}</div>
                {join(am.has_vending_machine && '自販機・ドリンクバー', am.has_food_corner && '食事処・軽食', am.has_massage_chair && 'マッサージ機', am.has_tv_manga_corner && 'テレビ・漫画', am.has_coin_laundry && 'コインランドリー')}
              </Card>
              <Card title="サロン・サービス">{services.join('／') || (d.amenities ? 'なし' : '未登録')}</Card>
              <Card title="駐車場">
                <div>{pk.has_parking ? join(pk.capacity != null && `${pk.capacity}台`, roof, parkingFee) || 'あり' : pk.has_parking === 0 ? 'なし' : '未登録'}</div>
                {pk.has_bicycle_parking ? '駐輪場あり' : ''}
              </Card>
              <Card title="決済・レンタル">
                <div>{join(pay.credit_card_accepted && 'クレジット', ...d.methods) || (d.payment ? '現金のみ' : '未登録')}</div>
                {rt.towel_rental ? <div>タオルレンタル{typeof rt.towel_rental_fee === 'number' ? yen(rt.towel_rental_fee) : 'あり'}</div> : null}
                {pay.discount_note}
              </Card>
              {others.length ? <Card title="その他設備">{others.map((o) => <div>{o}</div>)}</Card> : null}
              <Card title="バリアフリー・利用">
                <div>{join(ac.stroller_allowed != null && `ベビーカー${ac.stroller_allowed ? '可' : '不可'}`, tattoo && `タトゥー${tattoo}`) || '—'}</div>
                {ac.wheelchair_accessible ? '車椅子対応' : ''}{ac.accessibility_note ? `（${ac.accessibility_note}）` : ''}
              </Card>
            </div>
          </Section>

          <Section id="hours" en="HOURS" title="営業時間">
            <div class="box"><table>
              <thead><tr><th></th><th>営業時間（男湯・女湯共通）</th></tr></thead>
              <tbody>
                {hoursTable(d).map(([label, value]) => <tr><th>{label}</th><td>{value}</td></tr>)}
                {upcoming.length ? <tr><th>臨時休業</th><td>{upcoming.map(md).join('、')}</td></tr> : null}
              </tbody>
            </table></div>
          </Section>

          <Section id="price" en="PRICE" title="料金">
            <div class="box">
              <table>
                <thead><tr><th></th><th>平日</th><th>土日祝</th><th>特定{season?.season_name ? `：${season.season_name}` : ''}</th></tr></thead>
                <tbody>
                  {([['大人', 'adult'], ['中人（小学生）', 'child'], ['小人（未就学児）', 'infant']] as const).map(([label, col]) => (
                    <tr><th>{label}</th>{['weekday', 'holiday', 'season'].map((t) => <td><b>{yen(price(t)?.[col])}</b></td>)}</tr>
                  ))}
                </tbody>
              </table>
              <div class="note">特定料金の適用期間：{season?.season_period ?? '設定なし'}</div>
            </div>
          </Section>

          {full ? (
            <Section id="photos" en="PHOTO" title="写真">
              {d.photos.length ? (
                <div class="photos">
                  {d.photos.map((p, i) => <input type="radio" name="photo" id={`ph${i}`} checked={i === 0} aria-label={p.caption ?? `写真${i + 1}`} />)}
                  {d.photos.map((p, i) => <img class="main-photo" id={`main${i}`} src={p.url} alt={p.caption ?? ''} />)}
                  <div class="thumbs">{d.photos.map((p, i) => <label for={`ph${i}`}><img src={p.url} alt={p.caption ?? ''} /></label>)}</div>
                  <style>{raw(d.photos.map((_, i) => `#ph${i}:checked ~ #main${i}{display:block}`).join(''))}</style>
                </div>
              ) : <div class="box pad">写真はまだ登録されていません。</div>}
            </Section>
          ) : null}

          {full ? <Calendar events={withClosures(d.events, d.closures)} month={month} today={clock.date} name={s.name} tel={tel} /> : null}

          <Section id="access" en="ACCESS" title="アクセス">
            <div class="box pad">
              {s.address}<br />
              {station}{station ? '／' : ''}{pk.has_parking ? `駐車場${pk.capacity != null ? `${pk.capacity}台` : 'あり'}` : pk.has_parking === 0 ? '駐車場なし' : ''}<br />
              電話：{tel ? <a href={tel}>{s.phone}</a> : '—'}
              {map ? <><br /><a href={map} rel="noopener noreferrer" target="_blank">地図で見る</a></> : null}
              {d.union ? <><br />所属：{d.union.url ? <a href={d.union.url} rel="noopener noreferrer" target="_blank">{d.union.name}</a> : d.union.name}</> : null}
            </div>
          </Section>
        </main>
        <footer>
          © 銭湯ナビ（仮）<br />
          位置情報：<a href="https://www.gsi.go.jp/" rel="noopener noreferrer" target="_blank">国土地理院</a>の住所検索をもとに作成<br />
          アイコン：<a href="https://github.com/jdecked/twemoji" rel="noopener noreferrer" target="_blank">Twemoji</a>（<a href="https://creativecommons.org/licenses/by/4.0/deed.ja" rel="noopener noreferrer" target="_blank">CC BY 4.0</a>）<br />
          <a href={`/claim/${encodeURIComponent(s.id)}`}>オーナーの方へ（このお店の情報を編集する）</a>
        </footer>
        <script>{raw(`document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[href]');
  if (!a || !navigator.sendBeacon) return;
  var kind = a.protocol === 'tel:' ? 'tel' : a.hostname === 'www.openstreetmap.org' ? 'map' : '';
  if (kind) navigator.sendBeacon(${JSON.stringify(`/tap/${encodeURIComponent(s.id)}/`)} + kind);
});`)}</script>
        <div class="sticky">
          {tel ? <a class="primary" href={tel}>電話する</a> : null}
          {map ? <a href={map} rel="noopener noreferrer" target="_blank">地図を見る</a> : null}
        </div>
      </body>
    </html>
  );
};
