// 銭湯の新規登録と詳細編集
import { Hono } from 'hono';
import type { FC, PropsWithChildren } from 'hono/jsx';
import { jstClock } from '../lib/hours';
import { iso } from './auth';
import { all, friendly, insert, logRow, save, snapshot, type Kind } from './data';
import {
  BASIC, COLD_FIELDS, GENDERS, PLANS, PRICE_FIELDS, SAUNA_FIELDS, SAUNA_TYPES, SEASON_FIELDS, SINGLE, WEEKDAYS, parseField, parseTime,
  type Field, type Values,
} from './fields';
import { Input, Page, form, type AdminEnv, type Ctx, type Form } from './ui';

export const edit = new Hono<AdminEnv>();
const TABS: [Kind, string][] = [['basic', '基本情報'], ['hours', '営業時間'], ['price', '料金'], ['facility', '設備']];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

async function basicFields(c: Ctx): Promise<Field[]> {
  const unions = await all<{ id: string; name: string }>(c.env.DB, 'SELECT id, name FROM unions ORDER BY name');
  return BASIC.map((f) => (f.col === 'union_id' ? { ...f, options: unions.map((u) => [u.id, u.name] as [string, string]) } : f));
}
function parseBasic(f: Form, fields: Field[], errors: string[]): Values {
  return Object.fromEntries(fields.map((x) => [`sento.${x.col}`, parseField(x, f.get(`sento.${x.col}`), errors)]));
}

edit.get('/new', async (c) => {
  const [fields, prefs] = await Promise.all([basicFields(c), all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM prefectures ORDER BY id')]);
  const defaults: Record<string, string> = { category: 'sento', operator_type: 'private', theme_color: 'beni', status: 'pending', last_verified_at: jstClock(new Date()).date };
  return c.html(
    <Page title="銭湯の新規登録" staff={c.get('staff')} current="stores" error={c.req.query('error')}>
      <form method="post" class="box">
        <div class="grid">
          <label>都道府県<select name="prefecture_id">{prefs.map((p) => <option value={p.id} selected={p.id === 14}>{p.name}</option>)}</select></label>
          {fields.map((x) => <Input name={`sento.${x.col}`} field={x} value={defaults[x.col]} />)}
        </div>
        <p><button class="primary">登録する</button></p>
      </form>
    </Page>,
  );
});

edit.post('/new', async (c) => {
  const f = await form(c);
  const errors: string[] = [];
  const values = parseBasic(f, await basicFields(c), errors);
  const fail = (m: string) => c.redirect(`/admin/stores/new?error=${encodeURIComponent(m)}`, 303);
  if (errors.length) return fail(errors.join('、'));
  const id = crypto.randomUUID();
  const row = { id, prefecture_id: Number(f.get('prefecture_id')), ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k.slice('sento.'.length), v])) };
  try {
    await c.env.DB.batch([
      insert(c.env.DB, 'sento', [row]),
      insert(c.env.DB, 'update_logs', [logRow(id, 'basic', {}, {}, [], { type: 'staff', id: c.get('staff').id }, '新規登録')]),
    ]);
  } catch (e) {
    return fail(friendly(e));
  }
  return c.redirect(`/admin/stores/${id}?ok=${encodeURIComponent('登録しました')}`, 303);
});

const Fieldset: FC<PropsWithChildren<{ title: string }>> = ({ title, children }) => <div class="box"><h2>{title}</h2>{children}</div>;
const Save = () => <p><button class="primary">保存</button></p>;

export const HoursForm: FC<{ v: Values }> = ({ v }) => {
  const at = (w: number) => (v[`hours.${w}`] == null ? '' : String(v[`hours.${w}`]));
  const times = (s: string) => (s && s !== 'closed' ? s.split('-') : ['', '']);
  const firstOf = (days: number[]) => times(days.map(at).find((s) => s && s !== 'closed') ?? '');
  const wd = firstOf([1, 2, 3, 4, 5]);
  const we = firstOf([6, 0]);
  const mode = v['sento.hours_mode'];
  const holiday = at(7) === '' ? 'follow' : at(7) === 'closed' ? 'closed' : 'time';
  const time = (name: string, value: string | undefined, label: string) => <label>{label}<input name={name} value={value ?? ''} placeholder="15:00" size={6} /></label>;
  return (
    <>
      <Fieldset title="入力方法">
        <div class="row">
          {([['grouped', '平日・土日祝でまとめる'], ['daily', '曜日ごとに設定']] as const).map(([k, l]) => (
            <label class="check"><input type="radio" name="hours_mode" value={k} checked={mode === k} /> {l}</label>
          ))}
        </div>
      </Fieldset>
      <Fieldset title="平日・土日祝でまとめる場合">
        <div class="row">{time('wd_open', wd[0], '平日の開店')}{time('wd_close', wd[1], '平日の閉店')}{time('we_open', we[0], '土日祝の開店')}{time('we_close', we[1], '土日祝の閉店')}</div>
        <div class="row"><span>定休曜日</span>{DAY_ORDER.map((w) => <label class="check"><input type="checkbox" name="closed" value={w} checked={at(w) === 'closed'} /> {WEEKDAYS[w]}</label>)}</div>
      </Fieldset>
      <Fieldset title="曜日ごとに設定する場合">
        {DAY_ORDER.map((w) => (
          <div class="row">
            <b>{WEEKDAYS[w]}曜</b>{time(`d${w}_open`, times(at(w))[0], '開店')}{time(`d${w}_close`, times(at(w))[1], '閉店')}
            <label class="check"><input type="checkbox" name={`d${w}_closed`} value="1" checked={at(w) === 'closed'} /> 休み</label>
          </div>
        ))}
      </Fieldset>
      <Fieldset title="祝日と定休日の表示">
        <div class="row">
          <label>祝日の扱い<select name="holiday">
            {([['follow', '曜日どおり'], ['closed', '休み'], ['time', '時間を指定']] as const).map(([k, l]) => <option value={k} selected={holiday === k}>{l}</option>)}
          </select></label>
          {time('h_open', times(at(7))[0], '祝日の開店（指定する場合）')}{time('h_close', times(at(7))[1], '祝日の閉店')}
          <label>定休日の表示（空欄なら曜日から作る）<input name="closed_days" value={String(v['sento.closed_days'] ?? '')} placeholder="月曜日／第3水曜など" /></label>
        </div>
      </Fieldset>
    </>
  );
};

export function parseHours(f: Form, errors: string[]): Values {
  const range = (a: string, b: string, label: string): string | null => {
    const [x, y] = [f.get(a).trim(), f.get(b).trim()];
    if (!x && !y) return null;
    const open = parseTime(x);
    const close = parseTime(y);
    if (!open || !close) { errors.push(`${label}は、開店と閉店を 15:00 の形式で入力してください`); return null; }
    return `${open}-${close}`;
  };
  const mode = f.get('hours_mode') === 'daily' ? 'daily' : 'grouped';
  const v: Values = { 'sento.hours_mode': mode };
  if (mode === 'grouped') {
    const wd = range('wd_open', 'wd_close', '平日の営業時間');
    const we = range('we_open', 'we_close', '土日祝の営業時間');
    const closed = f.all('closed').map(Number);
    if (!wd !== !we) errors.push('平日と土日祝の両方の営業時間を入力してください');
    for (let w = 0; w <= 6; w++) v[`hours.${w}`] = closed.includes(w) ? 'closed' : w === 0 || w === 6 ? we : wd;
  } else {
    for (let w = 0; w <= 6; w++) v[`hours.${w}`] = f.get(`d${w}_closed`) ? 'closed' : range(`d${w}_open`, `d${w}_close`, `${WEEKDAYS[w]}曜`);
  }
  const holiday = f.get('holiday');
  v['hours.7'] = holiday === 'closed' ? 'closed' : holiday === 'time' ? range('h_open', 'h_close', '祝日の営業時間') : null;
  if (holiday === 'time' && v['hours.7'] === null) errors.push('祝日の営業時間を入力してください');
  const days = [1, 2, 3, 4, 5, 6, 0];
  const closedDays = days.filter((w) => v[`hours.${w}`] === 'closed').map((w) => `${WEEKDAYS[w]}曜日`).join('・');
  const anyHours = days.some((w) => v[`hours.${w}`] != null);
  v['sento.closed_days'] = f.get('closed_days').trim() || closedDays || (anyHours ? 'なし' : null);
  return v;
}

export function priceKeys(): { key: string; field: Field }[] {
  return PLANS.flatMap(([p, label]) => [...PRICE_FIELDS, ...(p === 'season' ? SEASON_FIELDS : [])]
    .map((x) => ({ key: `price.${p}.${x.col}`, field: { ...x, label: x.col.startsWith('season_') ? x.label : `${label} ${x.label}` } })));
}
const facilityKeys = (): { key: string; field: Field }[] => [
  ...GENDERS.flatMap(([g]) => SAUNA_TYPES.flatMap(([t]) => SAUNA_FIELDS.map((x) => ({ key: `sauna.${g}.${t}.${x.col}`, field: x })))),
  ...GENDERS.flatMap(([g]) => COLD_FIELDS.map((x) => ({ key: `cold.${g}.${x.col}`, field: x }))),
  ...SINGLE.flatMap((s) => s.fields.map((x) => ({ key: `${s.table}.${x.col}`, field: x }))),
];

function parseKeys(f: Form, keys: { key: string; field: Field }[], errors: string[]): Values {
  return Object.fromEntries(keys.map(({ key, field }) => [key, parseField(field, f.get(key), errors)]));
}

export function parsePrice(f: Form, errors: string[]): Values {
  const values = parseKeys(f, priceKeys(), errors);
  for (const [p, l] of PLANS) {
    if (values[`price.${p}.adult`] === null && Object.entries(values).some(([k, v]) => k.startsWith(`price.${p}.`) && v !== null)) errors.push(`${l}料金は大人の金額を入力してください`);
  }
  return values;
}
export function parseFacility(f: Form, errors: string[]): Values {
  const values = parseKeys(f, facilityKeys(), errors);
  for (const n of [1, 2]) {
    if (values[`amenities.other_facility_${n}_fee`] !== null && values[`amenities.other_facility_${n}_name`] === null) errors.push(`その他設備${n}の名前を入力してください`);
  }
  for (const name of ['bath_types', 'payment_methods']) values[name] = f.all(name).map(Number).sort((a, b) => a - b).join(',') || null;
  return values;
}

export const PriceFields: FC<{ v: Values }> = ({ v }) => (
  <>
    {PLANS.map(([p, l]) => (
      <Fieldset title={`${l}料金`}>
        <div class="row">{priceKeys().filter((k) => k.key.startsWith(`price.${p}.`)).map((k) => <Input name={k.key} field={k.field} value={v[k.key]} />)}</div>
      </Fieldset>
    ))}
  </>
);

type Option = { id: number; name: string };
export const FacilityFields: FC<{ v: Values; baths: Option[]; methods: Option[] }> = ({ v, baths, methods }) => {
  const input = (key: string, field: Field) => <Input name={key} field={field} value={v[key]} />;
  return (
    <>
      {SAUNA_TYPES.map(([t, l]) => (
        <Fieldset title={l}>
          {GENDERS.map(([g, gl]) => <div class="row"><b>{gl}</b>{SAUNA_FIELDS.map((x) => input(`sauna.${g}.${t}.${x.col}`, x))}</div>)}
        </Fieldset>
      ))}
      <Fieldset title="水風呂">{GENDERS.map(([g, gl]) => <div class="row"><b>{gl}</b>{COLD_FIELDS.map((x) => input(`cold.${g}.${x.col}`, x))}</div>)}</Fieldset>
      <Fieldset title="浴槽"><Checks name="bath_types" options={baths} value={v.bath_types} /></Fieldset>
      <Fieldset title="決済手段"><Checks name="payment_methods" options={methods} value={v.payment_methods} /></Fieldset>
      {SINGLE.map((s) => <Fieldset title={s.title}><div class="grid">{s.fields.map((x) => input(`${s.table}.${x.col}`, x))}</div></Fieldset>)}
    </>
  );
};

const Checks: FC<{ name: string; options: { id: number; name: string }[]; value: Values[string] | undefined }> = ({ name, options, value }) => {
  const on = String(value ?? '').split(',');
  return <div class="row">{options.map((o) => <label class="check"><input type="checkbox" name={name} value={o.id} checked={on.includes(String(o.id))} /> {o.name}</label>)}</div>;
};

edit.get('/:id', async (c) => {
  const id = c.req.param('id');
  const [store] = await all<{ name: string; owner_confirmed_at: string | null; status: string }>(c.env.DB, 'SELECT name, owner_confirmed_at, status FROM sento WHERE id = ?', id);
  if (!store) return c.text('銭湯が見つかりません', 404);
  const tab = (TABS.find(([k]) => k === c.req.query('tab'))?.[0] ?? 'basic') as Kind;
  const v = await snapshot(c.env.DB, id, tab);
  const fields = tab === 'basic' ? await basicFields(c) : [];
  const [baths, methods] = tab === 'facility'
    ? await Promise.all([
        all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM bath_types ORDER BY id'),
        all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM payment_methods ORDER BY id'),
      ])
    : [[], []];
  const input = (key: string, field: Field) => <Input name={key} field={field} value={v[key]} />;
  const temps = tab === 'hours' && v.temporary ? String(v.temporary).split(',') : [];

  return c.html(
    <Page title={store.name} staff={c.get('staff')} current="stores" ok={c.req.query('ok')} error={c.req.query('error')}>
      <div class="row" style="margin-bottom:10px">
        <a href="/admin/stores">← 銭湯一覧へ</a>
        <span class={store.owner_confirmed_at ? 'tag' : 'tag alert'}>お店の確認：{store.owner_confirmed_at ? '確認済み' : '確認前'}</span>
        {store.status === 'pending' ? <span class="tag">確認中（公開していません）</span> : <a href={`/sento/${id}`} target="_blank">公開ページを開く</a>}
        {' '}<a href={`/admin/content/${id}`}>お知らせ・イベント・写真</a>
      </div>
      <nav class="row" style="margin-bottom:10px">
        {TABS.map(([k, l]) => (k === tab ? <b>{l}</b> : <a href={`/admin/stores/${id}?tab=${k}`}>{l}</a>))}
      </nav>
      <form method="post" action={`/admin/stores/${id}/${tab}`}>
        {tab === 'basic' ? (
          <div class="box"><div class="grid">{fields.map((x) => input(`sento.${x.col}`, x))}</div></div>
        ) : tab === 'hours' ? (
          <HoursForm v={v} />
        ) : tab === 'price' ? (
          <PriceFields v={v} />
        ) : (
          <FacilityFields v={v} baths={baths!} methods={methods!} />
        )}
        <Save />
      </form>
      {tab === 'hours' ? (
        <Fieldset title="臨時休業日">
          <form method="post" action={`/admin/stores/${id}/closure`} class="row">
            <label>日付<input type="date" name="date" required /></label>
            <button name="action" value="add">追加</button>
          </form>
          {temps.map((d) => (
            <form method="post" action={`/admin/stores/${id}/closure`} class="row">
              <input type="hidden" name="date" value={d} /><span>{d}</span><button name="action" value="remove">取り消す</button>
            </form>
          ))}
        </Fieldset>
      ) : null}
    </Page>,
  );
});

const done = (c: Ctx, id: string, tab: Kind, key: 'ok' | 'error', message: string) =>
  c.redirect(`/admin/stores/${id}?tab=${tab}&${key}=${encodeURIComponent(message)}`, 303);

async function apply(c: Ctx, id: string, tab: Kind, values: Values) {
  try {
    const changed = await save(c.env.DB, id, tab, values, { type: 'staff', id: c.get('staff').id });
    return done(c, id, tab, 'ok', changed ? `保存しました（${iso().slice(0, 10)}）` : '変更はありません');
  } catch (e) {
    return done(c, id, tab, 'error', friendly(e));
  }
}

edit.post('/:id/closure', async (c) => {
  const id = c.req.param('id');
  const f = await form(c);
  const date = f.get('date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return done(c, id, 'hours', 'error', '日付を選んでください');
  const current = String((await snapshot(c.env.DB, id, 'hours')).temporary ?? '').split(',').filter((d) => d && d !== date);
  if (f.get('action') === 'add') current.push(date);
  return apply(c, id, 'hours', { temporary: current.sort().join(',') || null });
});

edit.post('/:id/:kind', async (c) => {
  const id = c.req.param('id');
  const kind = TABS.find(([k]) => k === c.req.param('kind'))?.[0];
  if (!kind) return c.text('ページが見つかりません', 404);
  const f = await form(c);
  const errors: string[] = [];
  let values: Values;
  if (kind === 'basic') values = parseBasic(f, await basicFields(c), errors);
  else if (kind === 'hours') values = parseHours(f, errors);
  else if (kind === 'price') values = parsePrice(f, errors);
  else values = parseFacility(f, errors);
  if (errors.length) return done(c, id, kind, 'error', errors.join('、'));
  return apply(c, id, kind, values);
});
