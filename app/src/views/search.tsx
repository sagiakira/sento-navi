// 検索サイト（全国の一覧・都道府県ページ）
import type { FC, PropsWithChildren } from 'hono/jsx';
import { raw } from 'hono/html';
import { LIST_SCRIPT, LOCATE_SCRIPT, PR_SCRIPT } from '../client/search';
import { PR_PC } from '../lib/pr';
import type { Card, PrefectureRow } from '../lib/list';
import { PREF_GEO, distanceKm, formatKm, slugOf } from '../lib/prefectures';
import { JsonLd } from './jsonld';
import { PR_CSS, SEARCH_CSS } from './searchStyle';

const SITE = '銭湯ナビ（仮）';
const FILTERS = [
  ['open', '今営業中'], ['sauna', 'サウナあり'], ['cold', '水風呂あり'], ['outdoor', '露天風呂'], ['parking', '駐車場あり'],
  ['towel', 'レンタルタオルあり'], ['late', '深夜営業（25時〜）'], ['pub', '公営施設'],
] as const;
const SORTS = [['near', '近い順'], ['rec', 'おすすめ順'], ['price', '料金が安い順'], ['late', '遅くまで営業']] as const;
const TAGS = [['sauna', 'サウナ'], ['cold', '水風呂'], ['outdoor', '露天風呂'], ['parking', '駐車場'], ['towel', 'レンタルタオル'], ['late', '深夜営業'], ['pub', '公営']] as const;
const LABEL = { open: '今営業中', outside: '営業時間外', closed: '本日定休日', temporary: '臨時休業', unknown: '時間未登録' } as const;

const Layout: FC<PropsWithChildren<{ title: string; description: string; canonical: string; jsonld?: unknown; wide?: boolean }>> = (p) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{p.title}</title>
      <meta name="description" content={p.description} />
      <link rel="canonical" href={p.canonical} />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap" />
      <style>{raw(SEARCH_CSS + PR_CSS)}</style>
      {p.jsonld ? <JsonLd data={p.jsonld} /> : null}
    </head>
    <body class={p.wide ? 'wide' : undefined}>
      <header><div class="wrap"><a class="logo" href="/">銭湯ナビ<small>街の銭湯を探す</small></a></div></header>
      {p.children}
      <footer class="wrap">© {SITE}<br />位置情報：<a href="https://www.gsi.go.jp/" rel="noopener noreferrer" target="_blank">国土地理院</a>の住所検索をもとに作成<br />アイコン：<a href="https://github.com/jdecked/twemoji" rel="noopener noreferrer" target="_blank">Twemoji</a>（<a href="https://creativecommons.org/licenses/by/4.0/deed.ja" rel="noopener noreferrer" target="_blank">CC BY 4.0</a>）</footer>
    </body>
  </html>
);

export const TopPage: FC<{ prefectures: PrefectureRow[]; origin: string; locate: boolean }> = ({ prefectures, origin, locate }) => {
  const regions = [...new Set(prefectures.map((p) => p.region))];
  return (
    <Layout title={`全国の銭湯を都道府県から探す｜${SITE}`} description="都道府県ごとに銭湯・スーパー銭湯を探せます。営業時間、料金、サウナや水風呂などの設備を確認できます。" canonical={`${origin}/all`} wide>
      {locate ? (
        <div id="wait" class="wrap" hidden>
          <div class="box wait">
            <b>📍 現在地を確認中…</b>
            <p>位置情報から、お近くの都道府県のトップページを表示します。位置情報は端末内だけで使います。</p>
            <button id="choose" type="button" class="chip">都道府県を選ぶ</button>
          </div>
        </div>
      ) : null}
      <div id="list">
        <div class="hero"><div class="wrap">
          <h1>全国の都道府県から、<br />銭湯を探す。</h1>
          <p>都道府県ごとにトップページがあります。下の一覧から都道府県を選んでください。</p>
          <div class="row">
            <a class="button" href="/">{locate ? '現在地をもう一度取得する' : '現在地の都道府県トップへ'}</a>
            <span id="guess" class="guess"></span>
          </div>
        </div></div>
        <main class="wrap">
          <div class="eyebrow">AREA</div>
          <h2>地域から探す</h2>
          {regions.map((region) => (
            <div class="region">
              <h3>{region}</h3>
              <ul>
                {prefectures.filter((p) => p.region === region).map((p) => (
                  <li class={p.is_published ? 'live' : 'soon'}>
                    <a href={`/${slugOf(p.id)}`}><b>{p.name}</b><small>{p.is_published ? `${p.sento_count}軒` : '準備中'}</small></a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p class="note">「準備中」の都道府県は、順次掲載を広げていきます。</p>
        </main>
      </div>
      {locate ? <script>{raw(LOCATE_SCRIPT)}</script> : null}
    </Layout>
  );
};

export const PrefPage: FC<{ pref: PrefectureRow; cards: Card[]; origin: string; dateLabel: string; pr?: Card[] }> = ({ pref, cards, origin, dateLabel, pr = [] }) => {
  // PC版は先頭の2店舗。モバイル版のバナーは、いま営業中の店だけ（最大3店舗）
  const prTop = pr.slice(0, PR_PC);
  const prOpen = pr.filter((c) => c.open);
  const slug = slugOf(pref.id);
  const [, lat, lng] = PREF_GEO[pref.id - 1]!;
  const km = (c: Card) => distanceKm([lat, lng], [c.lat, c.lng]);
  const sorted = [...cards].sort((a, b) => km(a) - km(b));
  const supers = cards.filter((c) => c.isSuper).length;
  const live = !!pref.is_published;
  const url = `${origin}/${slug}`;
  return (
    <Layout
      title={`${pref.name}の銭湯・スーパー銭湯${live ? `一覧（${cards.length}軒）` : ''}｜${SITE}`}
      description={live ? `${pref.name}の銭湯・スーパー銭湯を、今営業中・サウナ・水風呂・駐車場などの条件で探せます。営業時間と料金も掲載しています。` : `${pref.name}の銭湯は掲載の準備中です。`}
      canonical={url}
      wide
      jsonld={[
        { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: '全国', item: `${origin}/all` },
          { '@type': 'ListItem', position: 2, name: pref.name, item: url },
        ] },
        ...(live ? [{ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: sorted.map((c, i) => (
          { '@type': 'ListItem', position: i + 1, name: c.name, url: `${origin}/sento/${c.id}` })) }] : []),
      ]}
    >
      <main class="wrap">
        <nav class="crumbs"><a href="/all">全国</a> › <b>{pref.name}</b></nav>
        <h1>{pref.name}の銭湯{live ? <span class="total">{cards.length}軒</span> : null}</h1>
        <div class="row small">
          <span>📍 <span id="guess">{dateLabel}</span></span>
          <a class="chip" href="/">現在地から選び直す</a>
          <a class="chip strong" href="/all">他の都道府県を選ぶ</a>
        </div>
        {live && prTop.length ? (
          <section class="pr-top" aria-label="広告">
            <h2><span class="pr-badge">PR</span>注目の銭湯</h2>
            <div class="items">
              {prTop.map((c) => (
                <a class="box" href={`/sento/${c.id}`} rel="sponsored" style="display:block;color:inherit;text-decoration:none">
                  <b>{c.name}</b> <span class={c.open ? 'status open' : 'status'}>{LABEL[c.status]}</span>
                  <div class="facts"><span>{c.hours}</span><span>大人 {c.price}円</span></div>
                  <div class="more">詳しく ›</div>
                </a>
              ))}
            </div>
          </section>
        ) : null}
        {live ? (
          <>
            <h2 id="title">銭湯・スーパー銭湯一覧</h2>
            <div class="box controls js-only">
              <b>絞り込み</b>
              <div class="row"><span class="label">区分</span>
                {([['all', 'すべて', cards.length], ['sento', '銭湯', cards.length - supers], ['super', 'スーパー銭湯', supers]] as const).map(([k, label, n]) => (
                  <button type="button" class="chip" data-kind-pick={k} aria-pressed={k === 'all' ? 'true' : 'false'}>{label}（{n}）</button>
                ))}
              </div>
              <div class="row">{FILTERS.map(([k, label]) => <button type="button" class="chip" data-filter={k} aria-pressed="false">{label}</button>)}</div>
              <div class="row"><span class="label">並び替え</span>
                {SORTS.map(([k, label]) => <button type="button" class="chip" data-sort={k} aria-pressed={k === 'near' ? 'true' : 'false'}>{label}</button>)}
              </div>
            </div>
            <div><b id="count">{cards.length}</b> 軒が見つかりました（全 {cards.length} 軒中）</div>
            <div id="cards" class="cards" data-lat={lat} data-lng={lng}>
              {sorted.map((c) => (
                <article class="box card" data-lat={c.lat} data-lng={c.lng} data-kind={c.isSuper ? 'super' : 'sento'} data-price={c.price} data-close={c.closeAt}
                  data-open={+c.open} data-sauna={+c.sauna} data-cold={+c.cold} data-outdoor={+c.outdoor} data-parking={+c.parking} data-towel={+c.towel} data-late={+c.late} data-pub={+c.pub}>
                  <div class="head">
                    <span><h3>{c.name}</h3>{c.isSuper ? <span class="badge">スーパー銭湯</span> : null}</span>
                    <span class={c.open ? 'status open' : 'status'}>{LABEL[c.status]}</span>
                  </div>
                  <div class="area">{pref.name}{c.municipality}{c.walk != null ? `・駅から徒歩${c.walk}分` : ''}<span class="dist">県の中心から約{formatKm(km(c))}km</span></div>
                  <div class="facts"><span>{c.hours}</span><span>大人 {c.price}円</span></div>
                  <div class="tags">{TAGS.filter(([k]) => c[k]).map(([, label]) => <span>{label}</span>)}</div>
                  <a class="more" href={`/sento/${c.id}`} aria-label={`${c.name}の詳細ページを見る`}>詳細ページを見る</a>
                </article>
              ))}
            </div>
            <div id="empty" class="box wait" hidden={cards.length > 0}>
              条件に合う銭湯がありません。<br /><button type="button" id="clear" class="chip strong js-only">絞り込みを解除する</button>
            </div>
            <p class="note">※「今営業中」は、ページを表示した時点（{dateLabel}）で判定しています。<span id="origin">距離は県の中心からの直線距離の目安です。</span></p>
          </>
        ) : (
          <div class="box wait"><b>この都道府県は準備中です</b><p>掲載を順次広げています。お近くの銭湯の情報提供・掲載のご希望をお待ちしています。</p></div>
        )}
      </main>
      {live && prOpen.length ? (
        <aside id="pr-banner" class="pr-banner" aria-label="広告">
          <div class="slides">
            {prOpen.map((c) => (
              <a class="slide" href={`/sento/${c.id}`} rel="sponsored">
                <span class="pr-badge">PR</span><b>{c.name}</b><br />
                <small>{c.hours}　大人 {c.price}円　詳しく ›</small>
              </a>
            ))}
          </div>
          <div class="dots">{prOpen.map((c, i) => <button type="button" aria-label={`${c.name}を見る`}>{''}</button>)}</div>
          <button type="button" class="close" aria-label="広告を閉じる">×</button>
        </aside>
      ) : null}
      {live ? <script>{raw(LIST_SCRIPT)}</script> : null}
      {live && prOpen.length ? <script>{raw(PR_SCRIPT + "document.body.classList.add('has-pr');")}</script> : null}
    </Layout>
  );
};
