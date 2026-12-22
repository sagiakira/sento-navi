// オーナー申請の承認と、投稿（お知らせ・イベント・写真）の非公開化
import { Hono } from 'hono';
import { iso } from './auth';
import { all, insert, logRow } from './data';
import { mailInvite } from '../lib/mail';
import { Page, form, type AdminEnv, type Ctx } from './ui';

export const review = new Hono<AdminEnv>();

const go = (c: Ctx, path: string, key: 'ok' | 'error', m: string) => c.redirect(`/admin${path}?${key}=${encodeURIComponent(m)}`, 303);

type Claim = {
  id: string; sento_id: string; name: string; applicant_name: string; applicant_phone: string; applicant_email: string | null; applicant_role: string | null;
  evidence_url: string | null; status: 'pending' | 'approved' | 'rejected'; reject_reason: string | null; reviewed_at: string | null; owners: number;
};
const STATUS = { pending: '確認待ち', approved: '承認', rejected: '却下' };

review.get('/claims', async (c) => {
  const rows = await all<Claim>(c.env.DB,
    `SELECT q.*, s.name, (SELECT COUNT(*) FROM owner_accounts a WHERE a.is_active = 1 AND (a.sento_id = s.id OR (a.group_id IS NOT NULL AND a.group_id = s.group_id))) AS owners
       FROM owner_claims q JOIN sento s ON s.id = q.sento_id ORDER BY q.status <> 'pending', q.rowid DESC LIMIT 100`);
  return c.html(
    <Page title="オーナー申請" staff={c.get('staff')} current="claims" ok={c.req.query('ok')} error={c.req.query('error')}>
      {rows.length ? null : <p>申請はありません。</p>}
      {rows.map((q) => (
        <div class="box">
          <p>
            <b><a href={`/admin/stores/${q.sento_id}`}>{q.name}</a></b>　{STATUS[q.status]}<br />
            {q.applicant_name}（{q.applicant_role ?? '立場の入力なし'}）　{q.applicant_phone}　{q.applicant_email ?? 'メールなし'}
          </p>
          {q.evidence_url ? <p><a href={`/admin/claims/${q.id}/evidence`} target="_blank">本人確認の資料を開く</a></p> : null}
          {q.status === 'rejected' ? <p>却下の理由：{q.reject_reason}</p> : null}
          {q.status === 'pending' ? (
            <>
              {q.owners ? <p class="ng">この店舗には、すでにオーナーのアカウントがあります。申請者を確認してください。</p> : null}
              <form method="post" action={`/admin/claims/${q.id}/approve`}><button class="primary">承認してアカウントを作る</button></form>
              <form method="post" action={`/admin/claims/${q.id}/reject`} class="row">
                <label>却下の理由<input name="reason" maxlength={200} required /></label><button>却下する</button>
              </form>
            </>
          ) : null}
        </div>
      ))}
    </Page>,
  );
});

review.get('/claims/:id/evidence', async (c) => {
  const row = await c.env.DB.prepare('SELECT evidence_url FROM owner_claims WHERE id = ?').bind(c.req.param('id')).first<{ evidence_url: string | null }>();
  const file = row?.evidence_url ? await c.env.BUCKET.get(row.evidence_url) : null;
  if (!file) return c.text('資料がありません', 404);
  return c.body(await file.arrayBuffer(), 200, {
    'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
  });
});

type Account = { id: string; role: string; sento_id: string | null; group_id: string | null };

/**
 * 承認：その番号のアカウントがなければオーナーを作る。
 * 別の店のオーナーなら、両方の店を同じグループにして、グループオーナーにする。
 */
review.post('/claims/:id/approve', async (c) => {
  const db = c.env.DB;
  const claim = await db.prepare(
    `SELECT q.id, q.sento_id, q.applicant_name, q.applicant_phone, q.applicant_email, s.name, s.group_id FROM owner_claims q JOIN sento s ON s.id = q.sento_id WHERE q.id = ? AND q.status = 'pending'`,
  ).bind(c.req.param('id')).first<{ id: string; sento_id: string; applicant_name: string; applicant_phone: string; applicant_email: string | null; name: string; group_id: string | null }>();
  if (!claim) return go(c, '/claims', 'error', 'この申請は処理済みです');
  if (!claim.applicant_email) return go(c, '/claims', 'error', 'メールアドレスのない申請です。却下して、申請し直してもらってください');
  const account = await db.prepare('SELECT id, role, sento_id, group_id FROM owner_accounts WHERE email = ? OR phone = ?').bind(claim.applicant_email, claim.applicant_phone).first<Account>();
  if (account && account.role !== 'owner' && account.role !== 'group_owner') return go(c, '/claims', 'error', '運営の番号は、オーナーに使えません');

  const statements: D1PreparedStatement[] = [];
  let accountId = account?.id;
  if (!account) {
    accountId = crypto.randomUUID();
    statements.push(insert(db, 'owner_accounts', [{
      id: accountId, phone: claim.applicant_phone, email: claim.applicant_email, role: 'owner', sento_id: claim.sento_id, group_id: null, display_name: claim.applicant_name,
    }]));
  } else if (account.sento_id !== claim.sento_id) {
    let groupId = account.group_id;
    const first = account.sento_id;
    if (!groupId) {
      const other = await db.prepare('SELECT group_id FROM sento WHERE id = ?').bind(first).first<{ group_id: string | null }>();
      if (other?.group_id) return go(c, '/claims', 'error', '申請者の店舗は別のグループに入っています。先に確認してください');
      groupId = crypto.randomUUID();
    }
    if (claim.group_id && claim.group_id !== groupId) return go(c, '/claims', 'error', 'この店舗は別のグループに入っています');
    if (!account.group_id) {
      statements.push(
        insert(db, 'owner_groups', [{ id: groupId, name: `${claim.applicant_name} の店舗` }]),
        db.prepare('UPDATE sento SET group_id = ? WHERE id = ?').bind(groupId, first),
        db.prepare(`UPDATE owner_accounts SET role = 'group_owner', sento_id = NULL, group_id = ? WHERE id = ?`).bind(groupId, account.id),
      );
    }
    statements.push(db.prepare('UPDATE sento SET group_id = ? WHERE id = ?').bind(groupId, claim.sento_id));
  }
  if (account) statements.push(db.prepare('UPDATE owner_accounts SET is_active = 1, email = COALESCE(email, ?) WHERE id = ?').bind(claim.applicant_email, account.id));
  statements.push(
    db.prepare(`UPDATE owner_claims SET status = 'approved', reviewed_by = ?, reviewed_at = ?, created_account_id = ? WHERE id = ?`)
      .bind(c.get('staff').id, iso(), accountId!, claim.id),
  );
  await db.batch(statements);
  // 新しいアカウントには、端末を登録する招待リンクをメールで送る（リンクは画面にも出して、手渡しもできる）
  if (!account) {
    const url = await mailInvite(c.env, new URL(c.req.url).origin, 'owner', { id: accountId!, email: claim.applicant_email, display_name: claim.applicant_name }, c.get('staff').id);
    return go(c, '/claims', 'ok', `${claim.name} のオーナーを承認しました。招待のメールを送りました。招待リンク（24時間・1回だけ）：${url}`);
  }
  return go(c, '/claims', 'ok', `${claim.name} を、既存のオーナーのアカウントに追加しました`);
});

review.post('/claims/:id/reject', async (c) => {
  const reason = (await form(c)).get('reason').trim().slice(0, 200);
  if (!reason) return go(c, '/claims', 'error', '却下の理由を入力してください');
  await c.env.DB.prepare(`UPDATE owner_claims SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND status = 'pending'`)
    .bind(reason, c.get('staff').id, iso(), c.req.param('id')).run();
  return go(c, '/claims', 'ok', '却下しました');
});

// ---- 全店舗のイベント ----

review.get('/events', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 40);
  const status = ['published', 'cancelled', 'hidden'].includes(c.req.query('status') ?? '') ? c.req.query('status')! : '';
  const rows = await all<{ id: string; sento_id: string; name: string; title: string; event_date: string; event_end_date: string | null; status: string }>(c.env.DB,
    `SELECT e.id, e.sento_id, s.name, e.title, e.event_date, e.event_end_date, e.status FROM events e JOIN sento s ON s.id = e.sento_id
      WHERE (? = '' OR e.title LIKE '%' || ? || '%' OR s.name LIKE '%' || ? || '%') AND (? = '' OR e.status = ?) ORDER BY e.event_date DESC LIMIT 200`, q, q, q, status, status);
  const LABEL: Record<string, string> = { published: '公開中', cancelled: '中止', hidden: '非公開', draft: '下書き' };
  return c.html(
    <Page title="イベント管理" staff={c.get('staff')} current="events" ok={c.req.query('ok')}>
      <form method="get" class="box row">
        <label>店名・イベント名<input name="q" value={q} /></label>
        <label>状態<select name="status"><option value="">すべて</option>{Object.entries(LABEL).filter(([k]) => k !== 'draft').map(([k, l]) => <option value={k} selected={k === status}>{l}</option>)}</select></label>
        <button>検索</button>
      </form>
      <div class="box scroll">
        <table>
          <tr><th>開催日</th><th>銭湯</th><th>イベント</th><th>状態</th><th></th></tr>
          {rows.map((r) => (
            <tr>
              <td>{r.event_date}{r.event_end_date ? `〜${r.event_end_date}` : ''}</td>
              <td><a href={`/admin/content/${r.sento_id}`}>{r.name}</a></td><td>{r.title}</td><td>{LABEL[r.status] ?? r.status}</td>
              <td><form method="post" action={`/admin/content/${r.sento_id}/events/${r.id}`}><button>{r.status === 'hidden' ? '公開に戻す' : '非公開にする'}</button></form></td>
            </tr>
          ))}
        </table>
        {rows.length ? null : <p>該当するイベントはありません。</p>}
      </div>
    </Page>,
  );
});

// ---- 投稿の非公開化 ----

type Post = { id: string; title: string; status: string; date: string };

review.get('/content/:sid', async (c) => {
  const sid = c.req.param('sid');
  const db = c.env.DB;
  const [[sento], notices, events, photos] = await Promise.all([
    all<{ name: string }>(db, 'SELECT name FROM sento WHERE id = ?', sid),
    all<Post>(db, 'SELECT id, title, status, substr(published_at, 1, 10) AS date FROM notices WHERE sento_id = ? ORDER BY published_at DESC', sid),
    all<Post>(db, 'SELECT id, title, status, event_date AS date FROM events WHERE sento_id = ? ORDER BY event_date DESC', sid),
    all<{ id: string; url: string; caption: string | null }>(db, 'SELECT id, url, caption FROM photos WHERE sento_id = ? ORDER BY sort_order', sid),
  ]);
  if (!sento) return c.text('銭湯が見つかりません', 404);
  const posts = (kind: 'notices' | 'events', rows: Post[]) =>
    rows.length ? (
      <table>
        {rows.map((r) => (
          <tr>
            <td>{r.date}</td><td>{r.title}</td><td>{r.status === 'hidden' ? '非公開' : r.status === 'cancelled' ? '中止' : '公開中'}</td>
            <td><form method="post" action={`/admin/content/${sid}/${kind}/${r.id}`}><button>{r.status === 'hidden' ? '公開に戻す' : '非公開にする'}</button></form></td>
          </tr>
        ))}
      </table>
    ) : <p>ありません。</p>;
  return c.html(
    <Page title={`投稿：${sento.name}`} staff={c.get('staff')} current="stores" ok={c.req.query('ok')}>
      <div class="box"><h2>お知らせ</h2>{posts('notices', notices)}</div>
      <div class="box"><h2>イベント</h2>{posts('events', events)}</div>
      <div class="box">
        <h2>写真</h2>
        {photos.length ? null : <p>ありません。</p>}
        {photos.map((p) => (
          <form method="post" action={`/admin/content/${sid}/photos/${p.id}`} class="row">
            <img src={p.url} alt={p.caption ?? ''} width={200} /><button>削除する（元に戻せません）</button>
          </form>
        ))}
      </div>
    </Page>,
  );
});

review.post('/content/:sid/:kind{notices|events|photos}/:id', async (c) => {
  const { sid, kind, id } = c.req.param();
  const db = c.env.DB;
  const done = (summary: string, statement: D1PreparedStatement) => db.batch([
    statement,
    insert(db, 'update_logs', [logRow(sid, kind === 'photos' ? 'photo' : kind === 'events' ? 'event' : 'notice', {}, {}, [], { type: 'staff', id: c.get('staff').id }, summary)]),
  ]);
  if (kind === 'photos') {
    if (!(await db.prepare('SELECT 1 AS n FROM photos WHERE id = ? AND sento_id = ?').bind(id, sid).first())) return c.text('見つかりません', 404);
    await done('運営が写真を削除', db.prepare('DELETE FROM photos WHERE id = ? AND sento_id = ?').bind(id, sid));
    await c.env.BUCKET.delete(`photos/${sid}/${id}`);
  } else {
    const row = await db.prepare(`SELECT title, status FROM ${kind} WHERE id = ? AND sento_id = ?`).bind(id, sid).first<{ title: string; status: string }>();
    if (!row) return c.text('見つかりません', 404);
    const next = row.status === 'hidden' ? 'published' : 'hidden';
    await done(`運営が${next === 'hidden' ? '非公開にした' : '公開に戻した'}：${row.title}`, db.prepare(`UPDATE ${kind} SET status = ? WHERE id = ? AND sento_id = ?`).bind(next, id, sid));
  }
  return go(c, `/content/${sid}`, 'ok', '変更しました');
});
