-- ログインを、SMSの認証コードから「招待リンクによる端末登録＋メールのコード」に切り替える。
-- 電話番号は、ログインには使わず、運営からの折り返しの連絡先として残す。

ALTER TABLE owner_accounts ADD COLUMN email TEXT;
CREATE UNIQUE INDEX idx_owner_accounts_email ON owner_accounts(email) WHERE email IS NOT NULL;

ALTER TABLE owner_claims ADD COLUMN applicant_email TEXT;

DROP TABLE sms_codes;

-- メールで送る6桁のコード。purpose: login=ログイン、confirm=重要な操作の再確認
CREATE TABLE login_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'login' CHECK (purpose IN ('login','confirm')),
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_login_codes_email ON login_codes(email, created_at);

-- sessions を「登録した端末」として扱う
ALTER TABLE sessions ADD COLUMN label TEXT;
ALTER TABLE sessions ADD COLUMN last_seen_at TEXT;
ALTER TABLE sessions ADD COLUMN verified_at TEXT;

-- 1回だけ使えるリンク。register=端末の登録（運営の招待・復旧）、add_device=登録済みの端末からの追加、revoke_all=全端末の解除
CREATE TABLE invites (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES owner_accounts(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('register','add_device','revoke_all')),
  created_by TEXT REFERENCES owner_accounts(id),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
