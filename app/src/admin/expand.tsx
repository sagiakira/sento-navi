// 運営管理画面：PR枠の販売、組合との提携の記録
import { Hono } from 'hono';
import { iso } from './auth';
import { all } from './data';
import { Page, form, type AdminEnv, type Ctx } from './ui';
import { jstClock } from '../lib/hours';
import { loadSettings } from '../lib/billing';
import { PR_LIMIT, addPrSlot, firstFullDay } from '../lib/pr';

export const expand = new Hono<AdminEnv>();

const go = (c: Ctx, path: string, key: 'ok' | 'error', m: string) => c.redirect(`/admin/${path}?${key}=${encodeURIComponent(m)}`, 303);
const dateOk = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

// PR枠は販売に関わるので、管理者だけ
expand.use('/pr', async (c, next) => (c.get('staff').role === 'admin' ? next() : c.text('管理者だけが使えます', 403)));
expand.use('/pr/*', async (c, next) => (c.get('staff').role === 'admin' ? next() : c.text('管理者だけが使えます', 403)));

type Slot = { id: string; pref: string; name: string; start_date: string; end_date: string; sort_order: number };

expand.get('/pr', async (c) => {
  const today = jstClock(new Date()).date;
  const [slots, stores] = await Promise.all([
    all<Slot>(c.env.DB, `SELECT p.id, f.name AS pref, s.name, p.start_date, p.end_date, p.sort_order FROM pr_slots p JOIN sento s ON s.id = p.sento_id JOIN prefectures f ON f.id = p.prefecture_id ORDER BY p.end_date DESC, p.start_date DESC LIMIT 200`),
    all<{ id: string; name: string; pref: string }>(c.env.DB, `SELECT s.id, s.name, f.name AS pref FROM sento s JOIN prefectures f ON f.id = s.prefecture_id WHERE s.status = 'published' AND f.is_published = 1 ORDER BY f.id, s.name_kana LIMIT 2000`),
  ]);
  const state = (s: Slot) => (s.end_date < today ? '終了' : s.start_date > today ? '予定' : '掲載中');
  return c.html(
    <Page title="PR枠" staff={c.get('staff')} current="pr" ok={c.req.query('ok')} error={c.req.query('error')}>
      <p>都道府県ページの上部（PC）と、画面の下のバナー（モバイル）に出る広告です。同じ日に出せるのは、1県{PR_LIMIT}店舗まで。1年目（有料の開始日より前）は出せません。PC は並び順の先頭2店舗、モバイルのバナーは、いま営業中の店だけを出します。</p>
      <form method="post" action="/admin/pr" class="box row">
        <label>銭湯<select name="sento_id" required>{stores.map((s) => <option value={s.id}>{s.pref}　{s.name}</option>)}</select></label>
        <label>開始日<input type="date" name="start_date" value={today} required /></label>
        <label>終了日<input type="date" name="end_date" required /></label>
        <label>並び順（小さい順）<input type="number" name="sort_order" value="0" min="0" max="9" /></label>
        <button class="primary">枠を追加</button>
      </form>
      <div class="box scroll">
        <table>
          <tr><th>県</th><th>銭湯</th><th>期間</th><th>並び順</th><th>状態</th><th></th></tr>
          {slots.map((s) => (
            <tr>
              <td>{s.pref}</td><td>{s.name}</td><td>{s.start_date}〜{s.end_date}</td><td>{s.sort_order}</td><td>{state(s)}</td>
              <td><form method="post" action={`/admin/pr/${s.id}/delete`}><button>削除</button></form></td>
            </tr>
          ))}
        </table>
        {slots.length ? null : <p>枠はありません。</p>}
      </div>
    </Page>,
  );
});

expand.post('/pr', async (c) => {
  const f = await form(c);
  const [start, end] = [f.get('start_date'), f.get('end_date')];
  if (!dateOk(start) || !dateOk(end) || end < start) return go(c, 'pr', 'error', '期間は、開始日より後の終了日を入れてください');
  const settings = await loadSettings(c.env.DB);
  if (!settings) return go(c, 'pr', 'error', '先に「料金設定」で、有料の開始日を登録してください');
  if (start < settings.paid_start_date) return go(c, 'pr', 'error', `PR枠は、1年目（有料の開始日 ${settings.paid_start_date} より前）には出しません。開始日をその日以降にしてください`);
  const [store] = await all<{ prefecture_id: number }>(c.env.DB, `SELECT prefecture_id FROM sento WHERE id = ? AND status = 'published'`, f.get('sento_id'));
  if (!store) return go(c, 'pr', 'error', '公開中の銭湯を選んでください');
  const dup = await all(c.env.DB, 'SELECT 1 AS x FROM pr_slots WHERE sento_id = ? AND start_date <= ? AND end_date >= ?', f.get('sento_id'), end, start);
  if (dup.length) return go(c, 'pr', 'error', 'この銭湯は、その期間にすでに枠があります');
  const full = await firstFullDay(c.env.DB, store.prefecture_id, start, end);
  if (full) return go(c, 'pr', 'error', `${full} は、すでに${PR_LIMIT}店舗が入っています`);
  await addPrSlot(c.env.DB, { prefecture_id: store.prefecture_id, sento_id: f.get('sento_id'), start_date: start, end_date: end, sort_order: Math.min(9, Math.max(0, Number(f.get('sort_order')) || 0)) });
  return go(c, 'pr', 'ok', '追加しました');
});

expand.post('/pr/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM pr_slots WHERE id = ?').bind(c.req.param('id')).run();
  return go(c, 'pr', 'ok', '削除しました');
});

// ---- 組合 ----

const PARTNERSHIP = { none: '未連絡', contacted: '連絡中', agreed: '提携（許諾あり）' } as const;
type Union = { id: string; name: string; url: string | null; pref: string; partnership: keyof typeof PARTNERSHIP; permission_note: string | null; agreed_at: string | null; stores: number };

expand.get('/unions', async (c) => {
  const unions = await all<Union>(c.env.DB,
    `SELECT u.id, u.name, u.url, f.name AS pref, u.partnership, u.permission_note, u.agreed_at, (SELECT COUNT(*) FROM sento s WHERE s.union_id = u.id) AS stores
       FROM unions u JOIN prefectures f ON f.id = u.prefecture_id ORDER BY f.id, u.name`);
  return c.html(
    <Page title="組合との提携" staff={c.get('staff')} current="unions" ok={c.req.query('ok')} error={c.req.query('error')}>
      <p>組合の情報を使うときは、転載してよいかを組合ごとに確認し、ここに記録します。「提携（許諾あり）」にすると、所属する銭湯の公開ページに、組合の名前とサイトへのリンクを出します。組合は「マスタ管理」で追加します。</p>
      {unions.length ? null : <p>組合が登録されていません。</p>}
      {unions.map((u) => (
        <form method="post" action={`/admin/unions/${u.id}`} class="box">
          <h2>{u.pref}　{u.name}（所属 {u.stores}店舗）</h2>
          <div class="row">
            <label>状況<select name="partnership">{Object.entries(PARTNERSHIP).map(([k, l]) => <option value={k} selected={k === u.partnership}>{l}</option>)}</select></label>
            <label>組合のサイト<input type="url" name="url" value={u.url ?? ''} /></label>
          </div>
          <label>許諾の内容（いつ、誰から、どの範囲か）<textarea name="permission_note" maxlength={1000}>{u.permission_note ?? ''}</textarea></label>
          {u.agreed_at ? <p class="muted">提携にした日：{u.agreed_at.slice(0, 10)}</p> : null}
          <button class="primary">保存</button>
        </form>
      ))}
    </Page>,
  );
});

expand.post('/unions/:id', async (c) => {
  const f = await form(c);
  const status = f.get('partnership') as keyof typeof PARTNERSHIP;
  if (!(status in PARTNERSHIP)) return go(c, 'unions', 'error', '状況を選んでください');
  const note = f.get('permission_note').trim().slice(0, 1000) || null;
  if (status === 'agreed' && !note) return go(c, 'unions', 'error', '提携にするときは、許諾の内容を記録してください');
  const url = f.get('url').trim();
  if (url && !/^https?:\/\//.test(url)) return go(c, 'unions', 'error', 'サイトの URL は http:// か https:// で始めてください');
  await c.env.DB.prepare(
    `UPDATE unions SET partnership = ?, permission_note = ?, url = ?, agreed_at = CASE WHEN ? = 'agreed' THEN COALESCE(agreed_at, ?) ELSE NULL END WHERE id = ?`,
  ).bind(status, note, url || null, status, iso(), c.req.param('id')).run();
  return go(c, 'unions', 'ok', '保存しました');
});
