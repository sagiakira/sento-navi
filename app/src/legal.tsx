// 特定商取引法に基づく表記。空欄は、公開前に事業者の情報を記入する（空欄のままだと「準備中」と出る）
import { Hono } from 'hono';
import { loadSettings } from './lib/billing';
import { Page } from './owner/ui';

export const LEGAL = {
  seller: '', // 販売事業者
  representative: '', // 運営責任者
  address: '', // 所在地
  phone: '', // 電話番号
  email: '', // メールアドレス
};

type Env = { Bindings: { DB: D1Database } };
export const legal = new Hono<Env>();

legal.get('/tokushoho', async (c) => {
  const s = await loadSettings(c.env.DB);
  const v = (x: string) => x || '準備中';
  const rows: [string, string][] = [
    ['販売事業者', v(LEGAL.seller)],
    ['運営責任者', v(LEGAL.representative)],
    ['所在地', v(LEGAL.address)],
    ['電話番号', v(LEGAL.phone)],
    ['メールアドレス', v(LEGAL.email)],
    ['販売価格', s ? `月額${s.monthly_price.toLocaleString('ja-JP')}円（税込）／1店舗。グループで2店舗以上を契約すると、店舗数に応じて割引があります。` : '準備中'],
    ['商品代金以外の必要料金', 'なし（インターネット接続の費用はお客様のご負担です）'],
    ['支払い方法', 'クレジットカード'],
    ['支払い時期', '申し込み後の最初の請求日と、以後は毎月同じ日に請求します。'],
    ['提供時期', s ? `有料の開始日（${s.paid_start_date}）から。それより後に申し込んだ場合は、申し込み後すぐ。` : '準備中'],
    ['解約', 'オーナー画面の「契約・請求」からいつでも解約できます。次の請求日に契約が終わり、それまでは機能を使えます。日割りの返金はしません。'],
    ['返金', '提供するサービスの性質上、お支払い済みの料金は返金しません。ただし、運営の都合でサービスを提供できなかった場合は、その期間分を返金します。'],
    ['動作環境', 'インターネットに接続できるスマートフォンまたはパソコンと、携帯電話の番号（SMSを受け取れるもの）'],
  ];
  return c.html(
    <Page title="特定商取引法に基づく表記">
      <div class="box"><table>{rows.map(([k, x]) => <tr><th>{k}</th><td>{x}</td></tr>)}</table></div>
    </Page>,
  );
});
