-- M6：契約・請求・予告
-- 請求日は契約ごとに持つ（グループは同じ日にそろえて、まとめて請求する）
ALTER TABLE contracts ADD COLUMN billing_day INTEGER;

ALTER TABLE invoices ADD COLUMN billing_date TEXT;
ALTER TABLE invoices ADD COLUMN paid_at TEXT;
ALTER TABLE invoices ADD COLUMN charge_id TEXT;
ALTER TABLE invoices ADD COLUMN failure_reason TEXT;
-- 同じ支払い主（グループ、またはグループに入っていない店舗）に、同じ月の請求は1件だけ
CREATE UNIQUE INDEX idx_invoices_payer_month ON invoices(COALESCE(group_id, sento_id), billing_month);

-- 請求の内訳（店舗ごとの金額）
CREATE TABLE invoice_items (
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  sento_id TEXT NOT NULL REFERENCES sento(id),
  amount INTEGER NOT NULL,
  PRIMARY KEY (invoice_id, sento_id)
);

-- カード登録の途中の状態（決済事業者の画面へ行って戻ってくるまで）
CREATE TABLE checkouts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES owner_accounts(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('apply','update_card')),
  sento_ids TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT
);

-- 料金の予告などを送った記録
CREATE TABLE notification_logs (
  id TEXT PRIMARY KEY,
  sento_id TEXT NOT NULL REFERENCES sento(id),
  account_id TEXT REFERENCES owner_accounts(id),
  kind TEXT NOT NULL CHECK (kind IN ('paid_start','price_change','payment_failed')),
  status TEXT NOT NULL CHECK (status IN ('sent','failed')),
  body TEXT NOT NULL,
  sent_at TEXT NOT NULL
);
CREATE INDEX idx_notification_logs_account ON notification_logs(account_id, kind);

