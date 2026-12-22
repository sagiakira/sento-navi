// オーナー申請（公開ページの「オーナーの方へ」から）
import { Hono } from 'hono';
import type { FC, PropsWithChildren } from 'hono/jsx';
import { isEmail, normalizeEmail, normalizePhone } from './admin/auth';
import { insert } from './admin/data';
import { form } from './admin/ui';
import { readUpload } from './lib/files';
import { Page } from './owner/ui';

type Env = { Bindings: { DB: D1Database; BUCKET: R2Bucket } };
export const claim = new Hono<Env>();

/** いたずらで資料がたまらないように、確認待ちの件数を制限する */
const MAX_PENDING_PER_PHONE = 3;
const MAX_PENDING_PER_STORE = 5;

const nameOf = (db: D1Database, id: string) => db.prepare(`SELECT name FROM sento WHERE id = ? AND status = 'published'`).bind(id).first<{ name: string }>();

const Form: FC<PropsWithChildren<{ name: string; error?: string }>> = ({ name, error }) => (
  <Page title={`${name} のオーナー申請`} error={error}>
    <p>この銭湯を経営している方・お店の担当の方が、情報を編集するための申請です。運営が本人確認をしてから、登録したメールアドレスに、ログインの招待が届きます。</p>
    <form method="post" enctype="multipart/form-data" class="box">
      <label>お名前<input name="name" maxlength={60} required /></label>
      <label>メールアドレス（ログインに使います）<input name="email" type="email" inputmode="email" autocomplete="email" required /></label>
      <label>電話番号（運営からの確認の連絡に使います）<input name="phone" inputmode="tel" autocomplete="tel" required /></label>
      <label>お店での立場（経営者、店長など）<input name="role" maxlength={30} /></label>
      <label>本人確認の資料（営業許可書の写真など。JPEG・PNG・WebP・PDF、5MBまで）
        <input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required />
      </label>
      <p class="muted">お預かりした情報と資料は、本人確認と連絡にだけ使います。公開されません。</p>
      <button class="primary big">申請する</button>
    </form>
  </Page>
);

claim.get('/:id', async (c) => {
  const sento = await nameOf(c.env.DB, c.req.param('id'));
  return sento ? c.html(<Form name={sento.name} />) : c.text('ページが見つかりません', 404);
});

claim.post('/:id', async (c) => {
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.text('送信元が正しくありません', 403);
  const id = c.req.param('id');
  const sento = await nameOf(c.env.DB, id);
  if (!sento) return c.text('ページが見つかりません', 404);
  const f = await form(c);
  const name = f.get('name').trim().slice(0, 60);
  const phone = normalizePhone(f.get('phone'));
  const email = normalizeEmail(f.get('email'));
  const fail = (error: string) => c.html(<Form name={sento.name} error={error} />, 400);
  if (!name || !/^0\d{9,10}$/.test(phone)) return fail('お名前と電話番号を確認してください');
  if (!isEmail(email)) return fail('メールアドレスを確認してください');
  const pending = await c.env.DB.prepare(
    `SELECT SUM(applicant_phone = ?) AS phone, SUM(sento_id = ?) AS store FROM owner_claims WHERE status = 'pending'`,
  ).bind(phone, id).first<{ phone: number | null; store: number | null }>();
  if ((pending!.phone ?? 0) >= MAX_PENDING_PER_PHONE || (pending!.store ?? 0) >= MAX_PENDING_PER_STORE) return fail('確認待ちの申請があります。運営からの連絡をお待ちください');
  const upload = await readUpload(f.file('file'), true);
  if (typeof upload === 'string') return fail(upload);
  const claimId = crypto.randomUUID();
  const key = `claims/${claimId}`;
  await c.env.BUCKET.put(key, upload.data, { httpMetadata: { contentType: upload.type } });
  await insert(c.env.DB, 'owner_claims', [{
    id: claimId, sento_id: id, applicant_name: name, applicant_phone: phone, applicant_email: email, evidence_url: key,
    applicant_role: f.get('role').trim().slice(0, 30) || null, status: 'pending',
  }]).run();
  return c.html(
    <Page title="申請を受け付けました">
      <p>運営が確認して、ご連絡します。承認されたら、入力したメールアドレスに、<a href="/owner/login">オーナー画面</a>へのログインの招待が届きます。</p>
      <p><a href={`/sento/${encodeURIComponent(id)}`}>{sento.name}のページに戻る</a></p>
    </Page>,
  );
});
