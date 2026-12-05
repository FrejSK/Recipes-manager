import type { Hono } from 'hono';

import type { AdminUser, UserStatus } from '../../shared/api-types';
import { randomToken, sha256Hex } from '../crypto';
import type { AppEnv } from '../env';
import { apiError } from '../http';
import { requireAdmin } from '../middleware';
import { approveUser, findUserById } from '../users-repo';

const RESET_TOKEN_MS = 24 * 60 * 60 * 1000;

type AdminRow = {
  id: string;
  email: string;
  name: string;
  status: UserStatus;
  has_password: number;
  has_google: number;
  created_at: string;
  recipe_count: number;
};

const ADMIN_SELECT = `SELECT u.id, u.email, u.name, u.status,
  u.password_hash IS NOT NULL AS has_password,
  u.google_sub IS NOT NULL AS has_google,
  u.created_at,
  (SELECT COUNT(*) FROM recipes r WHERE r.user_id = u.id) AS recipe_count
  FROM users u`;

function toAdminUser(r: AdminRow): AdminUser {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    status: r.status,
    hasPassword: r.has_password === 1,
    hasGoogle: r.has_google === 1,
    createdAt: r.created_at,
    recipeCount: r.recipe_count,
  };
}

const TRANSITIONS: Record<'approve' | 'reject' | 'block', { from: UserStatus[]; to: UserStatus }> = {
  approve: { from: ['pending', 'rejected', 'blocked'], to: 'approved' },
  reject: { from: ['pending'], to: 'rejected' },
  block: { from: ['approved'], to: 'blocked' },
};

export function registerAdminRoutes(app: Hono<AppEnv>): void {
  app.use('/api/admin/*', requireAdmin);

  app.get('/api/admin/users', async (c) => {
    const { results } = await c.env.DB.prepare(
      `${ADMIN_SELECT}
       ORDER BY CASE WHEN u.status = 'pending' THEN 0 ELSE 1 END,
                CASE WHEN u.status = 'pending' THEN u.created_at END DESC,
                u.name COLLATE NOCASE`,
    ).all<AdminRow>();
    return c.json(results.map(toAdminUser));
  });

  for (const action of ['approve', 'reject', 'block'] as const) {
    app.post(`/api/admin/users/:id/${action}`, async (c) => {
      const db = c.env.DB;
      const id = c.req.param('id');
      if (id === c.get('user').id) return apiError(c, 'cannot_change_self', 400);
      const target = await findUserById(db, id);
      if (!target) return apiError(c, 'not_found', 404);
      const rule = TRANSITIONS[action];
      if (!rule.from.includes(target.status)) return apiError(c, 'invalid_transition', 409);
      if (action === 'approve') {
        await approveUser(db, target, c.get('deps').now());
      } else {
        await db.batch([
          db.prepare('UPDATE users SET status = ? WHERE id = ?').bind(rule.to, id),
          db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
          db.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(id),
        ]);
      }
      const row = await db.prepare(`${ADMIN_SELECT} WHERE u.id = ?`).bind(id).first<AdminRow>();
      return c.json(toAdminUser(row as AdminRow));
    });
  }

  app.post('/api/admin/users/:id/reset-link', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    if (id === c.get('user').id) return apiError(c, 'cannot_change_self', 400);
    const target = await findUserById(db, id);
    if (!target) return apiError(c, 'not_found', 404);
    if (target.status !== 'approved') return apiError(c, 'invalid_transition', 409);
    const token = randomToken();
    const expiresAt = new Date(c.get('deps').now().getTime() + RESET_TOKEN_MS).toISOString();
    await db.batch([
      db.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(id),
      db
        .prepare('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
        .bind(await sha256Hex(token), id, expiresAt),
    ]);
    return c.json({ url: `${new URL(c.req.url).origin}/nove-heslo/${token}` });
  });
}
