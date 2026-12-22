// ログイン：招待リンクによる端末の登録と、メールで送る6桁のコード。運営とオーナーで役割を分ける。
// sessions の1行が「登録した端末」。パスワードは使わない。
export type Staff = { id: string; phone: string; email: string | null; role: 'staff' | 'admin'; display_name: string | null };

export const CODE_MINUTES = 10;
export const SESSION_HOURS = 12; // 運営
export const OWNER_SESSION_DAYS = 90; // オーナーは最後の利用から
export const INVITE_HOURS = 24; // 招待リンク（運営が出す）
export const ADD_DEVICE_MINUTES = 5; // 端末の追加リンク
export const REVOKE_ALL_DAYS = 7; // 「全端末を解除」のリンク
export const CONFIRM_MINUTES = 10; // 重要な操作のあと、再確認なしで続けられる時間
const MAX_CODES_PER_DAY = 5; // 同じメールアドレスへは1分に1回、1日5回まで
const MAX_ATTEMPTS = 5;

export const iso = (d = new Date()) => `${d.toISOString().slice(0, 19)}Z`;
const later = (minutes: number) => iso(new Date(Date.now() + minutes * 60_000));
export const normalizePhone = (s: string) => s.normalize('NFKC').replace(/\D/g, '');
export const normalizeEmail = (s: string) => s.normalize('NFKC').trim().toLowerCase();
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 254;

async function sha256(s: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

export type Area = 'staff' | 'owner';
export type Owner = { id: string; phone: string; email: string | null; role: 'owner' | 'group_owner'; display_name: string | null; sento_id: string | null; group_id: string | null };
const ROLES: Record<Area, string> = { staff: "('staff','admin')", owner: "('owner','group_owner')" };
const accountSql = (area: Area) => `SELECT id, phone, email, role, display_name, sento_id, group_id FROM owner_accounts WHERE role IN ${ROLES[area]} AND is_active = 1`;
const sessionHours = (area: Area) => (area === 'owner' ? OWNER_SESSION_DAYS * 24 : SESSION_HOURS);

/** 登録のあるメールアドレスにだけコードを作る。登録の有無は呼び出し側の画面に出さない */
export async function issueCode(db: D1Database, email: string, area: Area = 'staff', purpose: 'login' | 'confirm' = 'login'): Promise<string | null> {
  if (!(await db.prepare(`${accountSql(area)} AND email = ?`).bind(email).first())) return null;
  const sent = await db.prepare('SELECT COUNT(*) AS day, SUM(created_at > ?) AS minute FROM login_codes WHERE email = ? AND created_at > ?')
    .bind(later(-1), email, later(-24 * 60)).first<{ day: number; minute: number | null }>();
  if (sent!.day >= MAX_CODES_PER_DAY || sent!.minute) return null;
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0');
  await db.prepare('INSERT INTO login_codes (id, email, purpose, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), email, purpose, await sha256(`${email}:${code}`), later(CODE_MINUTES), iso()).run();
  return code;
}

/** コードを確かめて使い切る。コードは新しいものだけが使え、5回間違えると無効 */
async function spendCode(db: D1Database, email: string, code: string, purpose: 'login' | 'confirm'): Promise<boolean> {
  const row = await db.prepare('SELECT id, code_hash, attempts FROM login_codes WHERE email = ? AND purpose = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
    .bind(email, purpose, iso()).first<{ id: string; code_hash: string; attempts: number }>();
  if (!row || row.attempts >= MAX_ATTEMPTS) return false;
  await db.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
  if (row.code_hash !== (await sha256(`${email}:${code}`))) return false;
  await db.prepare('UPDATE login_codes SET used_at = ? WHERE id = ?').bind(iso(), row.id).run();
  return true;
}

async function newSession(db: D1Database, accountId: string, area: Area, label: string | null): Promise<string> {
  const token = randomHex(32);
  await db.batch([
    db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at, label, last_seen_at, verified_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(await sha256(token), accountId, later(sessionHours(area) * 60), label, iso(), iso()),
    db.prepare('UPDATE owner_accounts SET last_login_at = ? WHERE id = ?').bind(iso(), accountId),
  ]);
  return token;
}

/** 成功したらセッションのトークンを返す */
export async function login(db: D1Database, email: string, code: string, area: Area = 'staff', label: string | null = null): Promise<string | null> {
  if (!(await spendCode(db, email, code, 'login'))) return null;
  const account = await db.prepare(`${accountSql(area)} AND email = ?`).bind(email).first<{ id: string }>();
  return account ? newSession(db, account.id, area, label) : null;
}

/** 重要な操作の前の再確認。送ったコードが合えば、このセッションを一定時間「確認済み」にする */
export async function confirmWithCode(db: D1Database, token: string, email: string, code: string): Promise<boolean> {
  const hash = await sha256(token);
  const session = await db.prepare('SELECT a.email FROM sessions s JOIN owner_accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?')
    .bind(hash, iso()).first<{ email: string | null }>();
  if (!session || session.email !== email || !(await spendCode(db, email, code, 'confirm'))) return false;
  await db.prepare('UPDATE sessions SET verified_at = ? WHERE token_hash = ?').bind(iso(), hash).run();
  return true;
}

export async function recentlyConfirmed(db: D1Database, token: string): Promise<boolean> {
  const row = await db.prepare('SELECT verified_at FROM sessions WHERE token_hash = ? AND revoked_at IS NULL').bind(await sha256(token)).first<{ verified_at: string | null }>();
  return !!row?.verified_at && row.verified_at > later(-CONFIRM_MINUTES);
}

// ---- 招待リンク ----
type InvitePurpose = 'register' | 'add_device' | 'revoke_all';
const INVITE_MINUTES: Record<InvitePurpose, number> = { register: INVITE_HOURS * 60, add_device: ADD_DEVICE_MINUTES, revoke_all: REVOKE_ALL_DAYS * 24 * 60 };

export async function createInvite(db: D1Database, accountId: string, purpose: InvitePurpose, createdBy: string | null): Promise<string> {
  const token = randomHex(32);
  await db.prepare('INSERT INTO invites (token_hash, account_id, purpose, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), accountId, purpose, createdBy, later(INVITE_MINUTES[purpose]), iso()).run();
  return token;
}

/** リンクを開いただけでは使わない（メールの自動チェックで消費されないように、画面で確認してから使う） */
export async function peekInvite(db: D1Database, token: string, purpose: InvitePurpose, area: Area) {
  return db.prepare(
    `SELECT i.account_id, a.display_name, a.email FROM invites i JOIN owner_accounts a ON a.id = i.account_id
      WHERE i.token_hash = ? AND i.purpose = ? AND i.used_at IS NULL AND i.expires_at > ? AND a.is_active = 1 AND a.role IN ${ROLES[area]}`,
  ).bind(await sha256(token), purpose, iso()).first<{ account_id: string; display_name: string | null; email: string | null }>();
}

/** 端末の登録。register は、そのアカウントの古い端末をすべて失効させる（復旧のため） */
export async function redeemInvite(db: D1Database, token: string, purpose: 'register' | 'add_device', area: Area, label: string | null): Promise<{ token: string; accountId: string } | null> {
  const invite = await peekInvite(db, token, purpose, area);
  if (!invite) return null;
  const hash = await sha256(token);
  const spent = await db.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(iso(), hash).run();
  if (!spent.meta.changes) return null;
  if (purpose === 'register') await db.prepare('UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL').bind(iso(), invite.account_id).run();
  return { token: await newSession(db, invite.account_id, area, label), accountId: invite.account_id };
}

/** 「全端末を解除」のリンク。使うと、そのアカウントのすべての端末が失効する */
export async function redeemRevokeAll(db: D1Database, token: string): Promise<boolean> {
  const hash = await sha256(token);
  const row = await db.prepare(`SELECT account_id FROM invites WHERE token_hash = ? AND purpose = 'revoke_all' AND used_at IS NULL AND expires_at > ?`).bind(hash, iso()).first<{ account_id: string }>();
  if (!row) return false;
  await db.batch([
    db.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ?').bind(iso(), hash),
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL').bind(iso(), row.account_id),
  ]);
  return true;
}

// ---- 端末の一覧と解除 ----
export type Device = { id: string; label: string | null; created_at: string; last_seen_at: string | null; current: boolean };

export async function devicesOf(db: D1Database, accountId: string, currentToken: string): Promise<Device[]> {
  const current = await sha256(currentToken);
  const rows = await db.prepare('SELECT token_hash, label, created_at, last_seen_at FROM sessions WHERE account_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC')
    .bind(accountId, iso()).all<{ token_hash: string; label: string | null; created_at: string; last_seen_at: string | null }>();
  return rows.results.map((r) => ({ id: r.token_hash.slice(0, 16), label: r.label, created_at: r.created_at, last_seen_at: r.last_seen_at, current: r.token_hash === current }));
}

export async function revokeDevice(db: D1Database, accountId: string, deviceId: string): Promise<void> {
  await db.prepare('UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND substr(token_hash, 1, 16) = ? AND revoked_at IS NULL').bind(iso(), accountId, deviceId).run();
}

export async function staffOfSession(db: D1Database, token: string): Promise<Staff | null> {
  return db.prepare(
    `SELECT a.id, a.phone, a.email, a.role, a.display_name FROM sessions s JOIN owner_accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND a.is_active = 1 AND a.role IN ('staff','admin')`,
  ).bind(await sha256(token), iso()).first<Staff>();
}

export async function ownerOfSession(db: D1Database, token: string): Promise<Owner | null> {
  const hash = await sha256(token);
  const account = await db.prepare(
    `SELECT a.id, a.phone, a.email, a.role, a.display_name, a.sento_id, a.group_id FROM sessions s JOIN owner_accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND a.is_active = 1 AND a.role IN ('owner','group_owner')`,
  ).bind(hash, iso()).first<Owner>();
  // 使うたびに期限を延ばす。書き込みは1日に1回まで
  if (account) {
    await db.prepare('UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE token_hash = ? AND expires_at < ?')
      .bind(later(OWNER_SESSION_DAYS * 24 * 60), iso(), hash, later((OWNER_SESSION_DAYS - 1) * 24 * 60)).run();
  }
  return account;
}

export async function logout(db: D1Database, token: string): Promise<void> {
  await db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?').bind(iso(), await sha256(token)).run();
}

/** ブラウザの情報から、端末の一覧に出す短い名前を作る */
export function describeDevice(ua: string | undefined): string | null {
  if (!ua) return null;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '不明な端末';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'ブラウザ';
  return `${os}・${browser}`;
}
