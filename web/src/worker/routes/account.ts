import type { Hono } from 'hono';
import { z } from 'zod';

import { hashPassword, validatePassword, verifyPassword } from '../crypto';
import type { AppEnv } from '../env';
import { apiError } from '../http';
import { requireApproved } from '../middleware';
import { updateUser } from '../users-repo';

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
    if (user.passwordHash) {
      const ok = currentPassword ? await verifyPassword(currentPassword, user.passwordHash) : false;
      if (!ok) return apiError(c, 'invalid_credentials', 401);
    }
    if (!validatePassword(newPassword)) return apiError(c, 'weak_password', 400);
    await updateUser(c.env.DB, user.id, { passwordHash: await hashPassword(newPassword) });
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
      .bind(user.id, c.get('sessionHash'))
      .run();
    return c.body(null, 204);
  });
}
