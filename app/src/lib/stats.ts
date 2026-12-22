// 公開ページの反応を日ごとの合計で数える。閲覧者を特定する情報は保存しない
export type Metric = 'page_views' | 'tel_taps' | 'map_taps';

export async function count(db: D1Database, sentoId: string, date: string, metric: Metric): Promise<void> {
  await db.prepare(
    `INSERT INTO page_daily_stats (sento_id, date, ${metric}) SELECT id, ?, 1 FROM sento WHERE id = ? AND status <> 'pending'
     ON CONFLICT(sento_id, date) DO UPDATE SET ${metric} = ${metric} + 1`,
  ).bind(date, sentoId).run();
}

export const isBot = (userAgent: string | undefined) => !userAgent || /bot|crawl|spider|preview|slurp/i.test(userAgent);
