// お知らせ、イベント、写真。どの操作も「選んでいる店舗の行」だけを対象にする
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { FC, PropsWithChildren } from 'hono/jsx';
import { iso } from '../admin/auth';
import { all, insert, logRow } from '../admin/data';
import { form, type Form } from '../admin/ui';
import { PHOTO_LIMIT, readUpload } from '../lib/files';
import { contractState, clockOf } from './dashboard';
import { Page, type Ctx, type OwnerEnv } from './ui';

export const content = new Hono<OwnerEnv>();

type Notice = { id: string; title: string; body: string | null; is_pinned: number; status: string; published_at: string };
type Event = {
  id: string; title: string; event_date: string; event_end_date: string | null; start_time: string | null; end_time: string | null;
  category: string; fee_text: string | null; detail: string | null; reservation_required: number; reservation_note: string | null; status: string;
};
type Photo = { id: string; url: string; caption: string | null };

const CATEGORIES = [['sauna', 'サウナ'], ['season', '季節の湯'], ['workshop', '教室・体験'], ['special', '特別営業']] as const;

const back = (c: Ctx, page: string, key: 'ok' | 'error', message: string) =>
  c.redirect(`/owner/s/${c.get('store').id}/${page}?${key}=${encodeURIComponent(message)}`, 303);
const record = (c: Ctx, kind: string, summary: string) =>
  insert(c.env.DB, 'update_logs', [logRow(c.get('store').id, kind, {}, {}, [], { type: 'owner', id: c.get('owner').id }, summary)]);

const limited = async (c: Ctx) => (await contractState(c.env.DB, c.get('store').id, clockOf(c).date)).limited;
/** 2年目以降の未契約の店舗は、投稿できない（登録済みのデータは残す） */
const locked = (page: string) => (c: Ctx) => back(c, page, 'error', '契約していないため、この機能は使えません');

const Screen: FC<PropsWithChildren<{ c: Ctx; title: string; page: string; locked: boolean }>> = ({ c, title, page, locked, children }) => (
  <Page title={title} store={c.get('store')} stores={c.get('stores')} current={page} ok={c.req.query('ok')} error={c.req.query('error')}>
    {locked ? <div class="warn">この店舗は未契約です。契約すると、この機能が使えます。登録した内容は残っています。</div> : children}
  </Page>
);

const text = (f: Form, name: string, max: number) => f.get(name).trim().slice(0, max) || null;

// ---- お知らせ ----

const NoticeForm: FC<{ n?: Notice }> = ({ n }) => (
  <form method="post" action={n ? `notices/${n.id}` : 'notices'}>
    <label>見出し<input name="title" value={n?.title ?? ''} maxlength={60} required /></label>
    <label>本文（任意）<textarea name="body" maxlength={1000}>{n?.body ?? ''}</textarea></label>
    <label class="check"><input type="checkbox" name="is_pinned" value="1" checked={!!n?.is_pinned} />いちばん上に表示する</label>
    <button class="primary big">{n ? '直して保存する' : '投稿する'}</button>
  </form>
);

content.get('/notices', async (c) => {
  const lock = await limited(c);
  const rows = lock ? [] : await all<Notice>(c.env.DB, 'SELECT * FROM notices WHERE sento_id = ? ORDER BY is_pinned DESC, published_at DESC', c.get('store').id);
  return c.html(
    <Screen c={c} title="お知らせ" page="notices" locked={lock}>
      <div class="box"><h2>新しく書く</h2><NoticeForm /></div>
      {rows.map((n) => (
        <div class="box">
          <h2>{n.title}</h2>
          <p class="muted">{n.published_at.slice(0, 10)}{n.status === 'hidden' ? '　運営により非公開' : ''}</p>
          <details><summary class="button">直す</summary><NoticeForm n={n} /></details>
          <form method="post" action={`notices/${n.id}/delete`} onsubmit="return confirm('このお知らせを削除しますか？')"><p><button>削除する</button></p></form>
        </div>
      ))}
    </Screen>,
  );
});

async function saveNotice(c: Ctx, id: string | null) {
  if (await limited(c)) return locked('notices')(c);
  const f = await form(c);
  const title = text(f, 'title', 60);
  if (!title) return back(c, 'notices', 'error', '見出しを入力してください');
  const sento = c.get('store').id;
  const values = [title, text(f, 'body', 1000), f.get('is_pinned') ? 1 : 0] as const;
  if (id) {
    const found = await c.env.DB.prepare('SELECT 1 AS n FROM notices WHERE id = ? AND sento_id = ?').bind(id, sento).first();
    if (!found) return c.text('ページが見つかりません', 404);
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE notices SET title = ?, body = ?, is_pinned = ? WHERE id = ? AND sento_id = ?').bind(...values, id, sento),
      record(c, 'notice', `お知らせを修正：${title}`),
    ]);
  } else {
    await c.env.DB.batch([
      insert(c.env.DB, 'notices', [{ id: crypto.randomUUID(), sento_id: sento, title, body: values[1], is_pinned: values[2], status: 'published', published_at: iso(), created_at: iso() }]),
      record(c, 'notice', `お知らせを投稿：${title}`),
    ]);
  }
  return back(c, 'notices', 'ok', '保存しました。公開ページに反映されています。');
}
content.post('/notices', (c) => saveNotice(c, null));
content.post('/notices/:id', (c) => saveNotice(c, c.req.param('id')));

/** お知らせとイベントの削除。ほかの店の行は見つからない扱いにする */
async function remove(c: Ctx, table: 'notices' | 'events', page: string, label: string, id: string) {
  if (await limited(c)) return locked(page)(c);
  const sento = c.get('store').id;
  const row = await c.env.DB.prepare(`SELECT title FROM ${table} WHERE id = ? AND sento_id = ?`).bind(id, sento).first<{ title: string }>();
  if (!row) return c.text('ページが見つかりません', 404);
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM ${table} WHERE id = ? AND sento_id = ?`).bind(id, sento),
    record(c, page === 'notices' ? 'notice' : 'event', `${label}を削除：${row.title}`),
  ]);
  return back(c, page, 'ok', '削除しました。');
}
content.post('/notices/:id/delete', (c) => remove(c, 'notices', 'notices', 'お知らせ', c.req.param('id')));

// ---- イベント ----

const EventForm: FC<{ e?: Event }> = ({ e }) => (
  <form method="post" action={e ? `events/${e.id}` : 'events'}>
    <label>タイトル<input name="title" value={e?.title ?? ''} maxlength={60} required /></label>
    <div class="row">
      <label>開催日<input type="date" name="event_date" value={e?.event_date ?? ''} required /></label>
      <label>終了日（数日続く場合だけ）<input type="date" name="event_end_date" value={e?.event_end_date ?? ''} /></label>
    </div>
    <div class="row">
      <label>開始時刻<input type="time" name="start_time" value={e?.start_time ?? ''} /></label>
      <label>終了時刻<input type="time" name="end_time" value={e?.end_time ?? ''} /></label>
      <label>分類<select name="category">{CATEGORIES.map(([v, l]) => <option value={v} selected={e?.category === v}>{l}</option>)}</select></label>
      <label>料金<input name="fee_text" value={e?.fee_text ?? ''} maxlength={60} placeholder="入浴料のみ など" /></label>
    </div>
    <label class="check"><input type="checkbox" name="reservation_required" value="1" checked={!!e?.reservation_required} />予約が必要</label>
    <label>予約の方法（予約が必要な場合）<input name="reservation_note" value={e?.reservation_note ?? ''} maxlength={100} /></label>
    <label>くわしい内容<textarea name="detail" maxlength={1000}>{e?.detail ?? ''}</textarea></label>
    <button class="primary big">{e ? '直して保存する' : '登録する'}</button>
  </form>
);

content.get('/events', async (c) => {
  const lock = await limited(c);
  const rows = lock ? [] : await all<Event>(c.env.DB, 'SELECT * FROM events WHERE sento_id = ? ORDER BY event_date DESC, start_time', c.get('store').id);
  return c.html(
    <Screen c={c} title="イベント" page="events" locked={lock}>
      <div class="box"><h2>新しく登録する</h2><EventForm /></div>
      {rows.map((e) => (
        <div class="box">
          <h2>{e.title}</h2>
          <p class="muted">
            {e.event_date}{e.event_end_date ? `〜${e.event_end_date}` : ''}
            {e.status === 'cancelled' ? '　中止' : e.status === 'hidden' ? '　運営により非公開' : ''}
          </p>
          <details><summary class="button">直す</summary><EventForm e={e} /></details>
          <div class="row">
            {e.status === 'hidden' ? null : (
              <form method="post" action={`events/${e.id}/cancel`}><button>{e.status === 'cancelled' ? '中止を取り消す' : '中止にする'}</button></form>
            )}
            <form method="post" action={`events/${e.id}/delete`} onsubmit="return confirm('このイベントを削除しますか？')"><button>削除する</button></form>
          </div>
        </div>
      ))}
    </Screen>,
  );
});

async function saveEvent(c: Ctx, id: string | null) {
  if (await limited(c)) return locked('events')(c);
  const f = await form(c);
  const title = text(f, 'title', 60);
  const date = (name: string) => (/^\d{4}-\d{2}-\d{2}$/.test(f.get(name)) && !Number.isNaN(Date.parse(f.get(name))) ? f.get(name) : null);
  const time = (name: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(f.get(name)) ? f.get(name) : null);
  const start = date('event_date');
  const end = date('event_end_date');
  const category = CATEGORIES.find(([v]) => v === f.get('category'))?.[0];
  if (!title || !start || !category) return back(c, 'events', 'error', 'タイトルと開催日と分類を入力してください');
  if (end && end < start) return back(c, 'events', 'error', '終了日は開催日より後にしてください');
  const row = {
    title, event_date: start, event_end_date: end === start ? null : end, start_time: time('start_time'), end_time: time('end_time'), category,
    fee_text: text(f, 'fee_text', 60), detail: text(f, 'detail', 1000),
    reservation_required: f.get('reservation_required') ? 1 : 0, reservation_note: text(f, 'reservation_note', 100), updated_at: iso(),
  };
  const sento = c.get('store').id;
  if (id) {
    const found = await c.env.DB.prepare('SELECT 1 AS n FROM events WHERE id = ? AND sento_id = ?').bind(id, sento).first();
    if (!found) return c.text('ページが見つかりません', 404);
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE events SET ${Object.keys(row).map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND sento_id = ?`).bind(...Object.values(row), id, sento),
      record(c, 'event', `イベントを修正：${title}`),
    ]);
  } else {
    await c.env.DB.batch([
      insert(c.env.DB, 'events', [{ id: crypto.randomUUID(), sento_id: sento, ...row, status: 'published', created_at: iso() }]),
      record(c, 'event', `イベントを登録：${title}`),
    ]);
  }
  return back(c, 'events', 'ok', '保存しました。公開ページに反映されています。');
}
content.post('/events', (c) => saveEvent(c, null));
content.post('/events/:id', (c) => saveEvent(c, c.req.param('id')));
content.post('/events/:id/delete', (c) => remove(c, 'events', 'events', 'イベント', c.req.param('id')));
content.post('/events/:id/cancel', async (c) => {
  if (await limited(c)) return locked('events')(c);
  const sento = c.get('store').id;
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(`SELECT title, status FROM events WHERE id = ? AND sento_id = ? AND status <> 'hidden'`).bind(id, sento).first<{ title: string; status: string }>();
  if (!row) return c.text('ページが見つかりません', 404);
  const next = row.status === 'cancelled' ? 'published' : 'cancelled';
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE events SET status = ?, updated_at = ? WHERE id = ? AND sento_id = ?').bind(next, iso(), id, sento),
    record(c, 'event', `イベントを${next === 'cancelled' ? '中止' : '中止から戻した'}：${row.title}`),
  ]);
  return back(c, 'events', 'ok', next === 'cancelled' ? '中止にしました。公開ページに「中止」と表示されます。' : '中止を取り消しました。');
});

// ---- 写真 ----

/** 長い辺を1600pxに縮めてから送る。縮められない端末では元のまま送り、サーバーで大きさを確かめる */
const RESIZE_SCRIPT = `document.querySelector('input[type=file]').addEventListener('change', function () {
  var input = this, file = input.files[0];
  if (!file || !window.createImageBitmap || !window.DataTransfer) return;
  var button = input.form.querySelector('button');
  button.disabled = true;
  createImageBitmap(file).then(function (img) {
    var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise(function (done) { canvas.toBlob(done, 'image/jpeg', 0.85); });
  }).then(function (blob) {
    var list = new DataTransfer();
    list.items.add(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
    input.files = list.files;
  }).catch(function () {}).then(function () { button.disabled = false; });
});`;

const photosOf = (c: Ctx) => all<Photo>(c.env.DB, 'SELECT id, url, caption FROM photos WHERE sento_id = ? ORDER BY sort_order, uploaded_at', c.get('store').id);

content.get('/photos', async (c) => {
  const lock = await limited(c);
  const rows = lock ? [] : await photosOf(c);
  return c.html(
    <Screen c={c} title="写真" page="photos" locked={lock}>
      {rows.length < PHOTO_LIMIT ? (
        <div class="box">
          <h2>写真を追加する（{rows.length}／{PHOTO_LIMIT}枚）</h2>
          <form method="post" enctype="multipart/form-data">
            <label>写真<input type="file" name="file" accept="image/jpeg,image/png,image/webp" required /></label>
            <label>説明（任意）<input name="caption" maxlength={60} /></label>
            <p class="muted">お客様が写っている写真は使わないでください。</p>
            <button class="primary big">追加する</button>
          </form>
          <script>{raw(RESIZE_SCRIPT)}</script>
        </div>
      ) : <div class="warn">写真は{PHOTO_LIMIT}枚までです。追加するには、どれかを削除してください。</div>}
      <div class="thumbs">
        {rows.map((p, i) => (
          <div class="box">
            <img src={p.url} alt={p.caption ?? `写真${i + 1}`} />
            <p>{i + 1}枚目　{p.caption}</p>
            <div class="row">
              {i > 0 ? <form method="post" action={`photos/${p.id}/up`}><button>前へ</button></form> : null}
              {i < rows.length - 1 ? <form method="post" action={`photos/${p.id}/down`}><button>後ろへ</button></form> : null}
              <form method="post" action={`photos/${p.id}/delete`} onsubmit="return confirm('この写真を削除しますか？')"><button>削除</button></form>
            </div>
          </div>
        ))}
      </div>
    </Screen>,
  );
});

content.post('/photos', async (c) => {
  if (await limited(c)) return locked('photos')(c);
  const f = await form(c);
  const rows = await photosOf(c);
  if (rows.length >= PHOTO_LIMIT) return back(c, 'photos', 'error', `写真は${PHOTO_LIMIT}枚までです`);
  const upload = await readUpload(f.file('file'), false);
  if (typeof upload === 'string') return back(c, 'photos', 'error', upload);
  const sento = c.get('store').id;
  const id = crypto.randomUUID();
  const url = `/files/photos/${encodeURIComponent(sento)}/${id}`;
  await c.env.BUCKET.put(`photos/${sento}/${id}`, upload.data, { httpMetadata: { contentType: upload.type } });
  await c.env.DB.batch([
    insert(c.env.DB, 'photos', [{ id, sento_id: sento, url, caption: text(f, 'caption', 60), sort_order: rows.length, uploaded_at: iso() }]),
    record(c, 'photo', '写真を追加'),
  ]);
  return back(c, 'photos', 'ok', '追加しました。公開ページに反映されています。');
});

content.post('/photos/:id/:op{up|down|delete}', async (c) => {
  if (await limited(c)) return locked('photos')(c);
  const rows = await photosOf(c);
  const i = rows.findIndex((p) => p.id === c.req.param('id'));
  if (i < 0) return c.text('ページが見つかりません', 404);
  const sento = c.get('store').id;
  const op = c.req.param('op');
  const [target] = rows.splice(i, 1);
  if (op !== 'delete') rows.splice(Math.max(0, i + (op === 'up' ? -1 : 1)), 0, target!);
  const order = rows.map((p, n) => c.env.DB.prepare('UPDATE photos SET sort_order = ? WHERE id = ? AND sento_id = ?').bind(n, p.id, sento));
  if (op === 'delete') {
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM photos WHERE id = ? AND sento_id = ?').bind(target!.id, sento), ...order, record(c, 'photo', '写真を削除')]);
    await c.env.BUCKET.delete(`photos/${sento}/${target!.id}`);
  } else {
    await c.env.DB.batch(order);
  }
  return back(c, 'photos', 'ok', op === 'delete' ? '削除しました。' : '順番を変えました。');
});
