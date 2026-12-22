// 決済と通知の事業者。事業者が決まるまでは、開発用の代わり（fake）だけを用意する。
// 本物を足すときは、この2つの型を実装して、getProvider / getNotifier で選べるようにする。
export type ChargeResult = { ok: true; chargeId: string } | { ok: false; reason: string };

export interface PaymentProvider {
  readonly name: string;
  /** カード登録の画面の URL を返す。登録が終わったら returnUrl に戻す（カード番号は自社のサーバーに送らない） */
  startCardRegistration(input: { returnUrl: string; ref: string }): Promise<{ url: string }>;
  /** 戻ってきたときのパラメーターから、決済事業者の顧客 ID を取り出す。検証できなければ null */
  finishCardRegistration(query: URLSearchParams): Promise<{ customerId: string } | null>;
  /** idempotencyKey が同じなら、二重に請求しない */
  charge(input: { customerId: string; amount: number; idempotencyKey: string; description: string }): Promise<ChargeResult>;
}

export interface Notifier {
  /** メールを送る。to はメールアドレス。ログインのコード、招待リンク、請求のお知らせに使う */
  send(to: string, body: string, subject?: string): Promise<{ ok: boolean; error?: string }>;
}

type Env = { PAYMENT_PROVIDER?: string; NOTIFIER?: string; RESEND_API_KEY?: string; MAIL_FROM?: string };

/**
 * 開発用の決済。カード登録の画面は /pay/fake/card。
 * 「支払いに失敗するカード」を選ぶと、顧客 ID が fake_ng_ で始まり、請求が必ず失敗する。
 */
export const fakeProvider: PaymentProvider = {
  name: 'fake',
  startCardRegistration: async ({ returnUrl, ref }) => ({ url: `/pay/fake/card?ref=${encodeURIComponent(ref)}&return=${encodeURIComponent(returnUrl)}` }),
  finishCardRegistration: async (q) => {
    const id = q.get('customer') ?? '';
    return /^fake_(ok|ng)_[0-9a-f-]{8,}$/.test(id) ? { customerId: id } : null;
  },
  charge: async ({ customerId, idempotencyKey }) =>
    customerId.startsWith('fake_ng_') ? { ok: false, reason: 'カードが拒否されました（開発用）' } : { ok: true, chargeId: `fake_charge_${idempotencyKey}` },
};

export const getProvider = (env: Env): PaymentProvider | null => (env.PAYMENT_PROVIDER === 'fake' ? fakeProvider : null);

/** 開発用：送ったことにするだけで、どこにも送らない。テストで中身を読めるよう、直近の50通をメモリに残す */
export const outbox: { to: string; subject: string; body: string }[] = [];
export const fakeNotifier: Notifier = {
  send: async (to, body, subject = '') => {
    outbox.push({ to, subject, body });
    if (outbox.length > 50) outbox.shift();
    return { ok: true };
  },
};

/**
 * Resend（https://resend.com）でメールを送る。API キー（RESEND_API_KEY）は wrangler の secret に入れる。
 * MAIL_FROM は、Resend で認証した自分のドメインのアドレス（例：銭湯ナビ <noreply@example.jp>）。
 * 失敗しても例外にせず、{ ok: false } を返す（呼び出し側が記録して、あとで送り直す）。
 */
export const resendNotifier = (apiKey: string, from: string, doFetch: typeof fetch = fetch): Notifier => ({
  send: async (to, body, subject = '【銭湯ナビ】お知らせ') => {
    try {
      const res = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text: body }),
      });
      return res.ok ? { ok: true } : { ok: false, error: `Resend ${res.status}` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'send failed' };
    }
  },
});

export const getNotifier = (env: Env): Notifier | null => {
  if (env.NOTIFIER === 'fake') return fakeNotifier;
  if (env.NOTIFIER === 'resend' && env.RESEND_API_KEY && env.MAIL_FROM) return resendNotifier(env.RESEND_API_KEY, env.MAIL_FROM);
  return null;
};
