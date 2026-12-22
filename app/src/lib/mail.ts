// ログインに関わるメール。送信事業者は src/lib/pay.ts の Notifier で差し替える。
import { CODE_MINUTES, createInvite, issueCode, type Area } from '../admin/auth';
import { getNotifier } from './pay';

type MailEnv = { DB: D1Database; NOTIFIER?: string; DEV_SHOW_CODE?: string };

/**
 * ログイン・再確認のコードを作って、メールで送る。
 * ok=false は「コードを届ける手段がない」（本番で送信事業者が未設定）。登録の有無は画面に出さない。
 * devCode は開発環境（DEV_SHOW_CODE=1）だけで、画面に出すために返す。
 */
export async function mailCode(env: MailEnv, email: string, area: Area, purpose: 'login' | 'confirm' = 'login'): Promise<{ ok: boolean; devCode: string | null }> {
  const notifier = getNotifier(env);
  const dev = env.DEV_SHOW_CODE === '1';
  if (!notifier && !dev) return { ok: false, devCode: null };
  const code = await issueCode(env.DB, email, area, purpose);
  if (code && notifier) {
    const what = purpose === 'login' ? 'ログイン' : '操作の確認';
    await notifier.send(email, `【銭湯ナビ】${what}のコードは ${code} です。${CODE_MINUTES}分以内に入力してください。\n心当たりがない場合は、このメールを無視してください。`, `【銭湯ナビ】${what}のコード`);
  }
  return { ok: true, devCode: dev ? code : null };
}

/** 招待リンクを作って、メールで送る。作ったリンクも返す（運営の画面に出して、手渡しもできるようにする） */
export async function mailInvite(env: MailEnv, origin: string, area: Area, account: { id: string; email: string | null; display_name: string | null }, createdBy: string | null): Promise<string> {
  const token = await createInvite(env.DB, account.id, 'register', createdBy);
  const url = `${origin}/${area === 'owner' ? 'owner' : 'admin'}/invite/${token}`;
  const notifier = getNotifier(env);
  if (notifier && account.email) {
    await notifier.send(account.email, `${account.display_name ?? ''} 様\n\n【銭湯ナビ】このリンクを開いて、この端末を登録してください（24時間・1回だけ使えます）。\n${url}\n\n心当たりがない場合は、このメールを無視してください。`, '【銭湯ナビ】端末の登録のご案内');
  }
  return url;
}

/** 新しい端末が登録されたことを知らせる。身に覚えがなければ、リンクから全端末を解除できる */
export async function notifyNewDevice(env: MailEnv, origin: string, accountId: string, area: Area): Promise<void> {
  const notifier = getNotifier(env);
  if (!notifier) return;
  const account = await env.DB.prepare('SELECT email FROM owner_accounts WHERE id = ?').bind(accountId).first<{ email: string | null }>();
  if (!account?.email) return;
  const token = await createInvite(env.DB, accountId, 'revoke_all', null);
  const url = `${origin}/${area === 'owner' ? 'owner' : 'admin'}/revoke/${token}`;
  await notifier.send(account.email, `【銭湯ナビ】新しい端末でログインされました。\n\n心当たりがある場合は、何もしなくて構いません。\n心当たりがない場合は、次のリンクですべての端末を解除してください。\n${url}`, '【銭湯ナビ】新しい端末でログインされました');
}
