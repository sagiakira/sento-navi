// 運営管理画面：更新情報、データ取り込み、マスタ管理、アカウント
import { Hono } from 'hono';
import { raw } from 'hono/html';
import { jstClock } from '../lib/hours';
import { iso, isEmail, normalizeEmail, normalizePhone } from './auth';
import { mailInvite } from '../lib/mail';
import { IMPORT_HEADERS, findDuplicates, readImport, toCsv, type Duplicate, type Existing, type ImportRow } from './csv';
import { all, changedKeys, friendly, insert, logRow, revert, save } from './data';
import type { Value, Values } from './fields';
import { Page, form, type AdminEnv, type Ctx } from './ui';

export const tools = new Hono<AdminEnv>();
const back = (c: Ctx, path: string, key: 'ok' | 'error', message: string) =>
  c.redirect(`/admin/${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(message)}`, 303);

// ---- 更新情報 ----
const KINDS: [string, string][] = [['basic', '基本情報'], ['hours', '営業時間'], ['price', '料金'], ['facility', '設備'], ['photo', '写真'], ['notice', 'お知らせ'], ['event', 'イベント'], ['contract', '契約']];
const ACTORS: Record<string, string> = { owner: 'オーナー', staff: '運営', import: 'データ取り込み' };

tools.get('/logs', async (c) => {
  const q = c.req.query('q') ?? '';
  const kind = c.req.query('kind') ?? '';
  const review = c.req.query('review') === '1';
  const cond: string[] = [];
  const args: string[] = [];
  if (q) { cond.push('instr(s.name, ?) > 0'); args.push(q); }
  if (kind) { cond.push('l.kind = ?'); args.push(kind); }
  if (review) cond.push('l.needs_review = 1');
  const rows = await all<{ id: string; sento_id: string; name: string; kind: string; summary: string; actor_type: string; status: string; needs_review: number; before_value: string | null; created_at: string }>(
    c.env.DB,
    `SELECT l.*, s.name FROM update_logs l JOIN sento s ON s.id = l.sento_id ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY l.created_at DESC, l.rowid DESC LIMIT 200`,
    ...args,
  );
  const jst = (s: string) => new Date(Date.parse(s) + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
  return c.html(
    <Page title="更新情報" staff={c.get('staff')} current="logs" ok={c.req.query('ok')} error={c.req.query('error')}>
      <form class="box row" method="get">
        <label>店舗名<input name="q" value={q} /></label>
        <label>種別<select name="kind"><option value="">すべて</option>{KINDS.map(([v, l]) => <option value={v} selected={v === kind}>{l}</option>)}</select></label>
        <label class="check"><input type="checkbox" name="review" value="1" checked={review} /> 要確認だけ</label>
        <button class="primary">絞り込む</button>
      </form>
      <div class="scroll"><table>
        <thead><tr><th>日時</th><th>銭湯</th><th>種別</th><th>内容</th><th>更新者</th><th>状態</th><th>操作</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr>
              <td style="white-space:nowrap">{jst(r.created_at)}</td>
              <td><a href={`/admin/stores/${r.sento_id}`}>{r.name}</a></td>
              <td>{KINDS.find(([k]) => k === r.kind)?.[1]}</td>
              <td>{r.needs_review ? <span class="tag alert">要確認</span> : null} {r.summary}</td>
              <td>{ACTORS[r.actor_type]}</td>
              <td>{r.status === 'reverted' ? '元に戻した' : '反映済み'}</td>
              <td>
                {r.needs_review ? <form method="post" action={`/admin/logs/${r.id}/reviewed`}><button>確認した</button></form> : null}
                {r.status === 'applied' && r.before_value ? <form method="post" action={`/admin/logs/${r.id}/revert`}><button>元に戻す</button></form> : null}
              </td>
            </tr>
          ))}
          {rows.length === 0 ? <tr><td colspan={7}>更新はありません</td></tr> : null}
        </tbody>
      </table></div>
    </Page>,
  );
});

tools.post('/logs/:id/reviewed', async (c) => {
  await c.env.DB.prepare('UPDATE update_logs SET needs_review = 0, reviewed_by = ?, reviewed_at = ? WHERE id = ?')
    .bind(c.get('staff').id, iso(), c.req.param('id')).run();
  return back(c, 'logs', 'ok', '確認済みにしました');
});
tools.post('/logs/:id/revert', async (c) => {
  const error = await revert(c.env.DB, c.req.param('id'));
  return error ? back(c, 'logs', 'error', error) : back(c, 'logs', 'ok', '元に戻しました');
});

// ---- データ取り込み ----
/** 1回の送信で更新する既存の銭湯の数。D1 の無料プランは1回の処理のクエリ数が限られる */
const UPDATES_PER_REQUEST = 1;
const MAX_BYTES = 500_000;

tools.get('/import/template.csv', (c) =>
  c.body(toCsv([[...IMPORT_HEADERS]]), 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sento-import.csv"' }));

tools.get('/import', (c) =>
  c.html(
    <Page title="データ取り込み" staff={c.get('staff')} current="import" ok={c.req.query('ok')} error={c.req.query('error')}>
      <div class="box">
        <p>自治体のオープンデータ・現地取材・AIで下書きしたデータを CSV で取り込みます。取り込む前に、内容と重複の候補を確認できます。</p>
        <p>利用規約で自動取得や転載を禁じているサイト・地図サービスの情報は使わないでください。写真と紹介文は写しません。</p>
        <p><a href="/admin/import/template.csv">ひな形（見出しだけの CSV）をダウンロード</a></p>
        <form method="post" action="/admin/import" enctype="multipart/form-data">
          <div class="row"><label>CSV ファイル（UTF-8）<input type="file" name="file" accept=".csv,text/csv" /></label></div>
          <label>または、CSV を貼り付ける<textarea name="csv" rows={6}></textarea></label>
          <p><button class="primary">内容を確認する</button></p>
        </form>
      </div>
    </Page>,
  ));

type Checked = ImportRow & { duplicates: Duplicate[] };

async function check(c: Ctx, text: string): Promise<{ rows: Checked[]; error: string | null }> {
  if (text.length > MAX_BYTES) return { rows: [], error: 'CSV が大きすぎます（500KBまで）' };
  const [prefs, existing] = await Promise.all([
    all<{ id: number; name: string }>(c.env.DB, 'SELECT id, name FROM prefectures'),
    all<Existing>(c.env.DB, 'SELECT id, prefecture_id, name, address, phone, lat, lng FROM sento'),
  ]);
  const { rows, error } = readImport(text, prefs);
  const seen: Existing[] = [];
  return {
    error,
    rows: rows.map((row) => {
      const duplicates = [
        ...findDuplicates(row, existing),
        ...findDuplicates(row, seen).map((d) => ({ id: null, name: d.name, reasons: ['CSV内で重複', ...d.reasons] })),
      ];
      const b = row.basic;
      seen.push({ id: String(row.line), prefecture_id: row.prefectureId, name: row.name, address: (b['sento.address'] ?? null) as string | null,
        phone: (b['sento.phone'] ?? null) as string | null, lat: (b['sento.lat'] ?? null) as number | null, lng: (b['sento.lng'] ?? null) as number | null });
      return { ...row, duplicates };
    }),
  };
}

const complete = (r: ImportRow) => r.basic['sento.lat'] != null && r.basic['sento.lng'] != null && r.price['price.weekday.adult'] != null;

tools.post('/import', async (c) => {
  const f = await form(c);
  const file = f.file('file');
  let text = f.get('csv');
  if (file && file.size) {
    if (file.size > MAX_BYTES) return back(c, 'import', 'error', 'CSV が大きすぎます（500KBまで）');
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      return back(c, 'import', 'error', '文字コードが UTF-8 ではありません。Excel では「CSV UTF-8」で保存してください');
    }
  }
  const { rows, error } = await check(c, text);
  if (error) return back(c, 'import', 'error', error);
  return c.html(
    <Page title="取り込み内容の確認" staff={c.get('staff')} current="import">
      <p>{rows.length}行。重複の候補がある行は「取り込まない」になっています。既存を更新する場合、CSV が空欄の項目は変えません。</p>
      <form method="post" action="/admin/import/run">
        <textarea name="csv" hidden>{text}</textarea>
        <div class="scroll"><table>
          <thead><tr><th>行</th><th>店舗名</th><th>住所</th><th>料金・位置</th><th>確認すること</th><th>処理</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr>
                <td>{r.line}</td>
                <td>{r.name}</td>
                <td>{String(r.basic['sento.address'] ?? r.basic['sento.municipality'] ?? '')}</td>
                <td>{complete(r) ? 'そろっている' : '不足'}</td>
                <td>
                  {r.errors.map((e) => <div class="tag alert">{e}</div>)}
                  {r.duplicates.map((d) => <div>重複候補：{d.id ? <a href={`/admin/stores/${d.id}`} target="_blank">{d.name}</a> : d.name}（{d.reasons.join('、')}）</div>)}
                </td>
                <td>
                  <select name={`action.${r.line}`}>
                    {r.errors.length ? null : <option value="new" selected={!r.duplicates.length}>新しく登録する</option>}
                    {r.errors.length ? null : r.duplicates.filter((d) => d.id).map((d) => <option value={`update:${d.id}`}>{d.name}を更新する</option>)}
                    <option value="skip" selected={!!r.errors.length || !!r.duplicates.length}>取り込まない</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <p><label class="check"><input type="checkbox" name="publish" value="1" /> 料金と位置がそろった新規の行は、公開にする（外すと「確認中」で登録）</label></p>
        <p><button class="primary">取り込む</button> <a href="/admin/import">やめる</a></p>
      </form>
    </Page>,
  );
});

const toColumns = (values: Values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k.slice(k.indexOf('.') + 1), v]));

/** 新しい銭湯をまとめて登録する（文の数を、行数によらず一定にする） */
function insertNew(c: Ctx, rows: ImportRow[], publish: boolean) {
  const sento: Record<string, Value>[] = [];
  const hours: Record<string, Value>[] = [];
  const prices: Record<string, Value>[] = [];
  const parking: Record<string, Value>[] = [];
  const logs: Record<string, Value>[] = [];
  const COLUMNS = ['name', 'name_kana', 'municipality', 'address', 'phone', 'lat', 'lng', 'data_source', 'last_verified_at'];
  const today = jstClock(new Date()).date;
  for (const r of rows) {
    const id = crypto.randomUUID();
    const b = toColumns(r.basic);
    sento.push({
      id, prefecture_id: r.prefectureId, ...Object.fromEntries(COLUMNS.map((k) => [k, b[k] ?? null])),
      last_verified_at: b.last_verified_at ?? today, category: b.category ?? 'sento', operator_type: b.operator_type ?? 'private', closed_days: r.hours['sento.closed_days'] ?? null,
      adult_price: r.price['price.weekday.adult'] ?? null, status: publish && complete(r) ? 'published' : 'pending',
    });
    for (let w = 0; w <= 6; w++) {
      const h = r.hours[`hours.${w}`];
      if (h == null) continue;
      const [open, close] = h === 'closed' ? [null, null] : String(h).split('-');
      hours.push({ sento_id: id, weekday: w, open_time: open ?? null, close_time: close ?? null, is_closed: h === 'closed' ? 1 : 0 });
    }
    for (const plan of ['weekday', 'holiday']) {
      const adult = r.price[`price.${plan}.adult`];
      if (adult != null) prices.push({ sento_id: id, plan_type: plan, adult, child: r.price[`price.${plan}.child`] ?? null, infant: r.price[`price.${plan}.infant`] ?? null });
    }
    const p = toColumns(r.parking);
    if (Object.keys(p).length) parking.push({ sento_id: id, nearest_station: p.nearest_station ?? null, walk_minutes_from_station: p.walk_minutes_from_station ?? null });
    logs.push(logRow(id, 'basic', {}, {}, [], { type: 'import', id: null }, '新規登録'));
  }
  const tables: [string, Record<string, Value>[]][] = [['sento', sento], ['business_hours', hours], ['price_plans', prices], ['parking', parking], ['update_logs', logs]];
  return tables.filter(([, list]) => list.length).map(([table, list]) => insert(c.env.DB, table, list));
}

/** 既存の銭湯を、CSV に入力がある項目だけ更新する */
async function updateExisting(c: Ctx, id: string, r: ImportRow) {
  const actor = { type: 'import', id: null } as const;
  const db = c.env.DB;
  const given = (v: Values) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null));
  await save(db, id, 'basic', given(r.basic), actor);
  if (Object.keys(r.hours).length) await save(db, id, 'hours', given(r.hours), actor);
  if (Object.keys(r.price).length) await save(db, id, 'price', r.price, actor);
  if (Object.keys(r.parking).length) {
    const [row] = await all<Record<string, Value>>(db, 'SELECT nearest_station, walk_minutes_from_station FROM parking WHERE sento_id = ?', id);
    const before = Object.fromEntries(Object.keys(r.parking).map((k) => [k, row?.[k.slice('parking.'.length)] ?? null]));
    const keys = changedKeys(before, r.parking);
    if (keys.length) {
      const cols = keys.map((k) => k.slice('parking.'.length));
      await db.batch([
        db.prepare(`INSERT INTO parking (sento_id, ${cols.join(', ')}) VALUES (?${', ?'.repeat(cols.length)}) ON CONFLICT(sento_id) DO UPDATE SET ${cols.map((x) => `${x} = excluded.${x}`).join(', ')}`)
          .bind(id, ...keys.map((k) => r.parking[k]!)),
        insert(db, 'update_logs', [logRow(id, 'facility', before, r.parking, keys, actor)]),
      ]);
    }
  }
}

tools.post('/import/run', async (c) => {
  const f = await form(c);
  const text = f.get('csv').replaceAll('\r\n', '\n');
  const { rows, error } = await check(c, text);
  if (error) return back(c, 'import', 'error', error);
  const action = (r: ImportRow) => f.get(`action.${r.line}`);
  const fresh = rows.filter((r) => !r.errors.length && action(r) === 'new');
  const updates = rows.filter((r) => !r.errors.length && action(r).startsWith('update:') && r.duplicates.some((d) => `update:${d.id}` === action(r)));
  const added = Number(f.get('added')) || 0;
  const updated = Number(f.get('updated')) || 0;
  const now = updates.slice(0, UPDATES_PER_REQUEST);
  const rest = updates.slice(UPDATES_PER_REQUEST);
  try {
    const statements = insertNew(c, fresh, f.get('publish') === '1');
    if (statements.length) await c.env.DB.batch(statements);
    for (const r of now) await updateExisting(c, action(r).slice('update:'.length), r);
  } catch (e) {
    return back(c, 'import', 'error', `取り込みに失敗しました：${friendly(e)}`);
  }
  const total = { added: added + fresh.length, updated: updated + now.length };
  if (!rest.length) return back(c, 'import', 'ok', `取り込みました（新規 ${total.added}件、更新 ${total.updated}件）`);
  // 残りの更新は、同じ内容をもう一度送って続ける
  return c.html(
    <Page title="取り込み中" staff={c.get('staff')} current="import">
      <p>新規 {total.added}件、更新 {total.updated}件。残り {rest.length}件を更新します。この画面を閉じないでください。</p>
      <form method="post" action="/admin/import/run" id="next">
        <textarea name="csv" hidden>{text}</textarea>
        <input type="hidden" name="added" value={total.added} /><input type="hidden" name="updated" value={total.updated} />
        {rest.map((r) => <input type="hidden" name={`action.${r.line}`} value={action(r)} />)}
        <button class="primary">続ける</button>
      </form>
      <script>{raw("document.getElementById('next').submit()")}</script>
    </Page>,
  );
});

// ---- マスタ管理（変更は admin だけ） ----
const MASTERS = [['bath_types', '浴槽タグ', 'sento_bath_types', 'bath_type_id'], ['payment_methods', '決済手段', 'sento_payment_methods', 'payment_method_id'], ['unions', '浴場組合', 'sento', 'union_id']] as const;

tools.get('/master', async (c) => {
  const isAdmin = c.get('staff').role === 'admin';
  const [prefs, ...lists] = await Promise.all([
    all<{ id: number; name: string; is_published: number }>(c.env.DB, 'SELECT id, name, is_published FROM prefectures ORDER BY id'),
    ...MASTERS.map(([table]) => all<{ id: string; name: string }>(c.env.DB, `SELECT id, name FROM ${table} ORDER BY ${table === 'unions' ? 'name' : 'id'}`)),
  ]);
  return c.html(
    <Page title="マスタ管理" staff={c.get('staff')} current="master" ok={c.req.query('ok')} error={c.req.query('error')}>
      {isAdmin ? null : <p class="warn">変更できるのは管理者（admin）だけです。</p>}
      {MASTERS.map(([table, title], i) => (
        <div class="box">
          <h2>{title}</h2>
          {lists[i]!.map((x) => (
            <form method="post" action={`/admin/master/${table}`} class="row">
              <input type="hidden" name="id" value={x.id} />
              <input name="name" value={x.name} aria-label={`${title}の名前`} readonly={!isAdmin} />
              {isAdmin ? <><button name="action" value="rename">名前を変える</button><button name="action" value="delete">削除</button></> : null}
            </form>
          ))}
          {isAdmin ? (
            <form method="post" action={`/admin/master/${table}`} class="row">
              {table === 'unions' ? <select name="prefecture_id" aria-label="都道府県">{prefs.map((p) => <option value={p.id} selected={p.id === 14}>{p.name}</option>)}</select> : null}
              <input name="name" aria-label={`追加する${title}`} required />
              <button name="action" value="add">追加</button>
            </form>
          ) : null}
        </div>
      ))}
      <div class="box">
        <h2>都道府県の公開</h2>
        <p>公開にした県は検索サイトに一覧を出し、ほかは「準備中」にします。</p>
        <div class="grid">
          {prefs.map((p) => (
            <form method="post" action="/admin/master/prefectures" class="row">
              <input type="hidden" name="id" value={p.id} />
              <span>{p.name}</span><span class="tag">{p.is_published ? '公開' : '準備中'}</span>
              {isAdmin ? <button name="action" value={p.is_published ? 'hide' : 'publish'}>{p.is_published ? '準備中に戻す' : '公開する'}</button> : null}
            </form>
          ))}
        </div>
      </div>
    </Page>,
  );
});

tools.post('/master/:table', async (c) => {
  if (c.get('staff').role !== 'admin') return c.text('管理者だけが変更できます', 403);
  const table = c.req.param('table');
  const f = await form(c);
  const action = f.get('action');
  const name = f.get('name').trim();
  const id = f.get('id');
  const db = c.env.DB;
  try {
    if (table === 'prefectures') {
      if (action === 'publish' && !(await db.prepare(`SELECT 1 AS n FROM sento WHERE prefecture_id = ? AND status = 'published' LIMIT 1`).bind(Number(id)).first())) {
        return back(c, 'master', 'error', '公開中の銭湯がないため、公開できません。先に銭湯を登録して公開してください');
      }
      await db.prepare('UPDATE prefectures SET is_published = ? WHERE id = ?').bind(action === 'publish' ? 1 : 0, Number(id)).run();
    } else if (MASTERS.some(([t]) => t === table)) {
      if (action === 'delete') {
        const [, , usedIn, column] = MASTERS.find(([t]) => t === table)!;
        if (await db.prepare(`SELECT 1 AS used FROM ${usedIn} WHERE ${column} = ? LIMIT 1`).bind(id).first()) return back(c, 'master', 'error', '使われているため削除できません');
        await db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
      } else if (!name) {
        return back(c, 'master', 'error', '名前を入力してください');
      } else if (action === 'rename') {
        await db.prepare(`UPDATE ${table} SET name = ? WHERE id = ?`).bind(name, id).run();
      } else if (table === 'unions') {
        await db.prepare('INSERT INTO unions (id, prefecture_id, name) VALUES (?, ?, ?)').bind(crypto.randomUUID(), Number(f.get('prefecture_id')), name).run();
      } else {
        await db.prepare(`INSERT INTO ${table} (name) VALUES (?)`).bind(name).run();
      }
    } else {
      return c.text('ページが見つかりません', 404);
    }
  } catch (e) {
    return back(c, 'master', 'error', friendly(e));
  }
  return back(c, 'master', 'ok', '保存しました');
});

// ---- 運営のアカウント（admin だけ） ----
tools.use('/accounts/*', async (c, next) => (c.get('staff').role === 'admin' ? next() : c.text('管理者だけが使えます', 403)));

tools.get('/accounts', async (c) => {
  if (c.get('staff').role !== 'admin') return c.text('管理者だけが使えます', 403);
  const rows = await all<{ id: string; phone: string; email: string | null; role: string; display_name: string | null; is_active: number; last_login_at: string | null }>(
    c.env.DB, `SELECT * FROM owner_accounts WHERE role IN ('staff','admin') ORDER BY role, phone`);
  return c.html(
    <Page title="アカウント" staff={c.get('staff')} current="accounts" ok={c.req.query('ok')} error={c.req.query('error')}>
      <form method="post" action="/admin/accounts" class="box row">
        <label>メールアドレス（ログインに使う）<input name="email" type="email" required /></label>
        <label>電話番号（連絡先）<input name="phone" inputmode="tel" required /></label>
        <label>名前<input name="display_name" /></label>
        <label>役割<select name="role"><option value="staff">staff（運営スタッフ）</option><option value="admin">admin（管理者）</option></select></label>
        <button class="primary">追加して招待を送る</button>
      </form>
      <p class="muted">追加すると、そのメールアドレスに、端末を登録する招待リンク（24時間・1回だけ）を送ります。別の管理者の招待は、自分では出せません。ほかの管理者が出してください。</p>
      <table>
        <thead><tr><th>メールアドレス</th><th>電話番号</th><th>名前</th><th>役割</th><th>最後のログイン</th><th>状態</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr>
              <td>{r.email ?? '—'}</td><td>{r.phone}</td><td>{r.display_name}</td><td>{r.role}</td><td>{r.last_login_at?.slice(0, 10) ?? '—'}</td>
              <td>
                {r.is_active ? '有効' : '無効'}
                {r.id !== c.get('staff').id ? (
                  <form method="post" action={`/admin/accounts/${r.id}`} style="display:inline;margin-left:8px">
                    <button name="active" value={r.is_active ? '0' : '1'}>{r.is_active ? '無効にする' : '有効にする'}</button>
                  </form>
                ) : null}
                {r.id !== c.get('staff').id && r.is_active && r.email ? (
                  <form method="post" action={`/admin/accounts/${r.id}/invite`} style="display:inline;margin-left:8px">
                    <button>招待を作り直す（古い端末は解除）</button>
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>,
  );
});

tools.post('/accounts', async (c) => {
  if (c.get('staff').role !== 'admin') return c.text('管理者だけが使えます', 403);
  const f = await form(c);
  const phone = normalizePhone(f.get('phone'));
  const email = normalizeEmail(f.get('email'));
  const role = f.get('role') === 'admin' ? 'admin' : 'staff';
  if (!/^0\d{9,10}$/.test(phone)) return back(c, 'accounts', 'error', '電話番号を確認してください');
  if (!isEmail(email)) return back(c, 'accounts', 'error', 'メールアドレスを確認してください');
  const account = { id: crypto.randomUUID(), email, display_name: f.get('display_name').trim() || null };
  try {
    await c.env.DB.prepare('INSERT INTO owner_accounts (id, phone, email, role, display_name) VALUES (?, ?, ?, ?, ?)')
      .bind(account.id, phone, email, role, account.display_name).run();
  } catch (e) {
    return back(c, 'accounts', 'error', friendly(e));
  }
  const url = await mailInvite(c.env, new URL(c.req.url).origin, 'staff', account, c.get('staff').id);
  return back(c, 'accounts', 'ok', `追加しました。招待リンク（24時間・1回だけ）：${url}`);
});

tools.post('/accounts/:id/invite', async (c) => {
  const id = c.req.param('id');
  if (id === c.get('staff').id) return back(c, 'accounts', 'error', '自分の招待は、ほかの管理者に出してもらってください');
  const account = await c.env.DB.prepare(`SELECT id, email, display_name FROM owner_accounts WHERE id = ? AND role IN ('staff','admin') AND is_active = 1 AND email IS NOT NULL`).bind(id).first<{ id: string; email: string; display_name: string | null }>();
  if (!account) return back(c, 'accounts', 'error', '招待を出せるアカウントがありません');
  const url = await mailInvite(c.env, new URL(c.req.url).origin, 'staff', account, c.get('staff').id);
  return back(c, 'accounts', 'ok', `招待リンク（24時間・1回だけ。使うと古い端末は解除されます）：${url}`);
});

tools.post('/accounts/:id', async (c) => {
  const id = c.req.param('id');
  if (id === c.get('staff').id) return back(c, 'accounts', 'error', '自分のアカウントは無効にできません');
  await c.env.DB.prepare(`UPDATE owner_accounts SET is_active = ? WHERE id = ? AND role IN ('staff','admin')`).bind((await form(c)).get('active') === '1' ? 1 : 0, id).run();
  return back(c, 'accounts', 'ok', '保存しました');
});
