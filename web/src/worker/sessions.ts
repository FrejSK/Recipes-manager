import { randomToken, sha256Hex } from './crypto';
import { mapUser, USER_COLUMNS, type DbUser, type UserRow } from './users-repo';

export const SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_MS = SESSION_DAYS * DAY_MS;
export const SESSION_COOKIE = 'sid';

export async function createSession(db: D1Database, userId: string, now: Date): Promise<string> {
  const token = randomToken();
  await db
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, renewed_at) VALUES (?, ?, ?, ?)')
    .bind(
      await sha256Hex(token),
      userId,
      new Date(now.getTime() + SESSION_MS).toISOString(),
      now.toISOString(),
    )
    .run();
  return token;
}

export async function getSession(
  db: D1Database,
  token: string,
  now: Date,
): Promise<{ user: UserRow; tokenHash: string; renewed: boolean } | null> {
  const tokenHash = await sha256Hex(token);
  const s = await db
    .prepare('SELECT user_id, expires_at, renewed_at FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ user_id: string; expires_at: string; renewed_at: string }>();
  if (!s) return null;
  if (s.expires_at <= now.toISOString()) {
    await deleteSession(db, tokenHash);
    return null;
  }
  const u = await db
    .prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`)
    .bind(s.user_id)
    .first<DbUser>();
  if (!u) return null;
  let renewed = false;
  if (now.getTime() - new Date(s.renewed_at).getTime() >= DAY_MS) {
    await db
      .prepare('UPDATE sessions SET expires_at = ?, renewed_at = ? WHERE token_hash = ?')
      .bind(new Date(now.getTime() + SESSION_MS).toISOString(), now.toISOString(), tokenHash)
      .run();
    renewed = true;
  }
  return { user: mapUser(u), tokenHash, renewed };
}

export async function deleteSession(db: D1Database, tokenHash: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
}

export async function deleteUserSessions(db: D1Database, userId: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
}

export function sessionCookie(token: string, _now: Date): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
