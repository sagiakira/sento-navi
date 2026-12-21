// 運営スタッフのログイン（電話番号＋SMSの認証コード）
export type Staff = { id: string; phone: string; role: 'staff' | 'admin'; display_name: string | null };

export const CODE_MINUTES = 5;
export const SESSION_HOURS = 12;
const MAX_CODES = 3; // 10分あたり
const MAX_ATTEMPTS = 5;

export const iso = (d = new Date()) => `${d.toISOString().slice(0, 19)}Z`;
const later = (minutes: number) => iso(new Date(Date.now() + minutes * 60_000));
export const normalizePhone = (s: string) => s.normalize('NFKC').replace(/\D/g, '');

async function sha256(s: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

const STAFF = `SELECT id, phone, role, display_name FROM owner_accounts WHERE role IN ('staff','admin') AND is_active = 1`;

/** 運営の番号にだけコードを作る。登録の有無は呼び出し側の画面に出さない */
export async function issueCode(db: D1Database, phone: string): Promise<string | null> {
  if (!(await db.prepare(`${STAFF} AND phone = ?`).bind(phone).first())) return null;
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM sms_codes WHERE phone = ? AND created_at > ?').bind(phone, later(-10)).first<{ n: number }>();
  if (recent!.n >= MAX_CODES) return null;
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0');
  await db.prepare('INSERT INTO sms_codes (id, phone, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), phone, await sha256(`${phone}:${code}`), later(CODE_MINUTES), iso()).run();
  return code;
}

/** 成功したらセッションのトークンを返す。コードは新しいものだけが使え、5回間違えると無効 */
export async function login(db: D1Database, phone: string, code: string): Promise<string | null> {
  const row = await db.prepare('SELECT id, code_hash, attempts FROM sms_codes WHERE phone = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
    .bind(phone, iso()).first<{ id: string; code_hash: string; attempts: number }>();
  if (!row || row.attempts >= MAX_ATTEMPTS) return null;
  await db.prepare('UPDATE sms_codes SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
  if (row.code_hash !== (await sha256(`${phone}:${code}`))) return null;
  const staff = await db.prepare(`${STAFF} AND phone = ?`).bind(phone).first<Staff>();
  if (!staff) return null;
  const token = randomHex(32);
  await db.batch([
    db.prepare('UPDATE sms_codes SET used_at = ? WHERE id = ?').bind(iso(), row.id),
    db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), staff.id, later(SESSION_HOURS * 60)),
    db.prepare('UPDATE owner_accounts SET last_login_at = ? WHERE id = ?').bind(iso(), staff.id),
  ]);
  return token;
}

export async function staffOfSession(db: D1Database, token: string): Promise<Staff | null> {
  return db.prepare(
    `SELECT a.id, a.phone, a.role, a.display_name FROM sessions s JOIN owner_accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND a.is_active = 1 AND a.role IN ('staff','admin')`,
  ).bind(await sha256(token), iso()).first<Staff>();
}

export async function logout(db: D1Database, token: string): Promise<void> {
  await db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?').bind(iso(), await sha256(token)).run();
}
