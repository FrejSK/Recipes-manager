import type { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv } from '../env';
import { hashPassword, normalizeEmail, sha256Hex, validatePassword, verifyPassword } from '../crypto';
import { apiError } from '../http';
import { clearLoginFailures, isLoginLocked, recordLoginFailure } from '../limits';
import { requireUser } from '../middleware';
import { clearSessionCookie, createSession, deleteSession, sessionCookie } from '../sessions';
import { findUserByEmail, findUserById, finishManualApproval, insertUser, isAdmin, rehashIfOutdated, toMe, type UserRow } from '../users-repo';

const registerSchema = z.object({
  email: z.string().transform(normalizeEmail).pipe(z.string().max(254).email()),
  name: z.string().trim().min(1).max(100),
  password: z.string(),
});

const resetSchema = z.object({ token: z.string().min(1), password: z.string() });

const loginSchema = z.object({
  email: z.string().transform(normalizeEmail),
  password: z.string(),
});

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

async function meFor(db: D1Database, user: UserRow, adminEmail: string) {
  let pending = 0;
  if (isAdmin(user, adminEmail)) {
    const r = await db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'")
      .first<{ n: number }>();
    pending = r?.n ?? 0;
  }
  return toMe(user, adminEmail, pending);
}

export function registerAuthRoutes(app: Hono<AppEnv>): void {
  app.post('/api/auth/register', async (c) => {
    const parsed = registerSchema.safeParse(await readJson(c));
    if (!parsed.success) return apiError(c, 'bad_request', 400);
    const { email, name, password } = parsed.data;
    if (!validatePassword(password)) return apiError(c, 'weak_password', 400);
    const db = c.env.DB;
    if (await findUserByEmail(db, email)) return apiError(c, 'email_taken', 409);
    const now = c.get('deps').now();
    let user: UserRow;
    try {
      user = await insertUser(db, {
        email,
        name,
        passwordHash: await hashPassword(password),
        status: 'pending',
        createdAt: now.toISOString(),
      });
    } catch (err) {
      if (err instanceof Error && /UNIQUE/i.test(err.message)) {
        return apiError(c, 'email_taken', 409);
      }
      throw err;
    }
    const token = await createSession(db, user.id, now);
    c.header('Set-Cookie', sessionCookie(token, now), { append: true });
    return c.json(await meFor(db, user, c.env.ADMIN_EMAIL), 201);
  });

  app.post('/api/auth/login', async (c) => {
    const parsed = loginSchema.safeParse(await readJson(c));
    if (!parsed.success) return apiError(c, 'bad_request', 400);
    const { email, password } = parsed.data;
    const db = c.env.DB;
    const now = c.get('deps').now();
    if (await isLoginLocked(db, email, now)) return apiError(c, 'too_many_attempts', 429);
    const user = await findUserByEmail(db, email);
    const ok = user?.passwordHash ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !ok) {
      await recordLoginFailure(db, email, now);
      return apiError(c, 'invalid_credentials', 401);
    }
    await clearLoginFailures(db, email);
    await rehashIfOutdated(db, user, password);
    const token = await createSession(db, user.id, now);
    c.header('Set-Cookie', sessionCookie(token, now), { append: true });
    return c.json(await meFor(db, await finishManualApproval(db, user, now), c.env.ADMIN_EMAIL), 200);
  });

  app.post('/api/auth/reset', async (c) => {
    const parsed = resetSchema.safeParse(await readJson(c));
    if (!parsed.success) return apiError(c, 'bad_request', 400);
    const { token, password } = parsed.data;
    const db = c.env.DB;
    const now = c.get('deps').now();
    const tokenHash = await sha256Hex(token);
    const row = await db
      .prepare('SELECT user_id, expires_at FROM reset_tokens WHERE token_hash = ?')
      .bind(tokenHash)
      .first<{ user_id: string; expires_at: string }>();
    if (!row) return apiError(c, 'invalid_token', 400);
    if (row.expires_at <= now.toISOString()) {
      await db.prepare('DELETE FROM reset_tokens WHERE token_hash = ?').bind(tokenHash).run();
      return apiError(c, 'invalid_token', 400);
    }
    const user = await findUserById(db, row.user_id);
    if (!user || user.status !== 'approved') return apiError(c, 'invalid_token', 400);
    if (!validatePassword(password)) return apiError(c, 'weak_password', 400);
    await db.batch([
      db
        .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .bind(await hashPassword(password), user.id),
      db.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(user.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    ]);
    const sid = await createSession(db, user.id, now);
    c.header('Set-Cookie', sessionCookie(sid, now), { append: true });
    const fresh = await findUserById(db, user.id);
    return c.json(await meFor(db, fresh as UserRow, c.env.ADMIN_EMAIL), 200);
  });

  app.post('/api/auth/logout', requireUser, async (c) => {
    await deleteSession(c.env.DB, c.get('sessionHash'));
    c.header('Set-Cookie', clearSessionCookie(), { append: true });
    return c.body(null, 204);
  });

  app.get('/api/me', requireUser, async (c) =>
    c.json(await meFor(c.env.DB, c.get('user'), c.env.ADMIN_EMAIL)),
  );
}
