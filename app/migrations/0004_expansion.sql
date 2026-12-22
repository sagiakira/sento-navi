-- M7：PR枠と、組合との提携
CREATE TABLE pr_slots (
  id TEXT PRIMARY KEY,
  prefecture_id INTEGER NOT NULL REFERENCES prefectures(id),
  sento_id TEXT NOT NULL REFERENCES sento(id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (end_date >= start_date)
);
CREATE INDEX idx_pr_slots_pref ON pr_slots(prefecture_id, start_date, end_date);

-- 組合との提携の状況。許諾を得た記録を残す（転載の可否は組合ごとに確認する）
ALTER TABLE unions ADD COLUMN partnership TEXT NOT NULL DEFAULT 'none' CHECK (partnership IN ('none','contacted','agreed'));
ALTER TABLE unions ADD COLUMN permission_note TEXT;
ALTER TABLE unions ADD COLUMN agreed_at TEXT;
