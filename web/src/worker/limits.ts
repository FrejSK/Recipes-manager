import { normalizeEmail } from './crypto';

export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_WINDOW_MINUTES = 15;
const WINDOW_MS = LOGIN_WINDOW_MINUTES * 60 * 1000;

export async function isLoginLocked(db: D1Database, email: string, now: Date): Promise<boolean> {
  const row = await db
    .prepare('SELECT count, window_start FROM failed_logins WHERE email = ?')
    .bind(normalizeEmail(email))
    .first<{ count: number; window_start: string }>();
  if (!row) return false;
  return (
    row.count >= LOGIN_MAX_FAILURES &&
    now.getTime() - new Date(row.window_start).getTime() < WINDOW_MS
  );
}

/** Starts a new window (count 1) when none exists or the old one expired, else increments. */
export async function recordLoginFailure(db: D1Database, email: string, now: Date): Promise<void> {
  const expiredBefore = new Date(now.getTime() - WINDOW_MS).toISOString();
  await db
    .prepare(
      `INSERT INTO failed_logins (email, count, window_start) VALUES (?, 1, ?)
       ON CONFLICT(email) DO UPDATE SET
         count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END`,
    )
    .bind(normalizeEmail(email), now.toISOString(), expiredBefore, expiredBefore)
    .run();
}

export async function clearLoginFailures(db: D1Database, email: string): Promise<void> {
  await db.prepare('DELETE FROM failed_logins WHERE email = ?').bind(normalizeEmail(email)).run();
}
