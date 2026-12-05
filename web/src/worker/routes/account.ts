import type { Hono } from 'hono';
import { z } from 'zod';

import { hashPassword, validatePassword, verifyPassword } from '../crypto';
import type { AppEnv } from '../env';
import { apiError } from '../http';
import { clearLoginFailures, isLoginLocked, recordLoginFailure } from '../limits';
import { requireApproved } from '../middleware';

const schema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string(),
});

export function registerAccountRoutes(app: Hono<AppEnv>): void {
  app.post('/api/account/password', requireApproved, async (c) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return apiError(c, 'bad_request', 400);
    const { currentPassword, newPassword } = parsed.data;
    const user = c.get('user');
    const db = c.env.DB;
    const now = c.get('deps').now();
    if (user.passwordHash) {
      if (await isLoginLocked(db, user.email, now)) return apiError(c, 'too_many_attempts', 429);
      const ok = currentPassword ? await verifyPassword(currentPassword, user.passwordHash) : false;
      if (!ok) {
        await recordLoginFailure(db, user.email, now);
        return apiError(c, 'invalid_credentials', 401);
      }
      await clearLoginFailures(db, user.email);
    }
    if (!validatePassword(newPassword)) return apiError(c, 'weak_password', 400);
    await db.batch([
      db
        .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .bind(await hashPassword(newPassword), user.id),
      db
        .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
        .bind(user.id, c.get('sessionHash')),
      db.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(user.id),
    ]);
    return c.body(null, 204);
  });
}
