-- 値上げは、適用開始日の1か月以上前に決めて知らせる。決めた新しい月額と適用開始日を持つ
ALTER TABLE service_settings ADD COLUMN next_price INTEGER CHECK (next_price IS NULL OR next_price >= 0);
ALTER TABLE service_settings ADD COLUMN next_price_from TEXT;

-- 料金設定（公開日・開始日・月額・割引）の変更履歴
CREATE TABLE settings_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES owner_accounts(id),
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);
