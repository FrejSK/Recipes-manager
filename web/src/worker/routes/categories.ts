import type { Hono } from 'hono';
import { z } from 'zod';

import {
  createCategory,
  deleteCategory,
  listCategories,
  renameCategory,
} from '../categories-repo';
import type { AppEnv } from '../env';
import { apiError } from '../http';
import { requireApproved } from '../middleware';

const schema = z.object({ name: z.string().trim().min(1).max(50) });

export function registerCategoryRoutes(app: Hono<AppEnv>): void {
  app.get('/api/categories', requireApproved, async (c) =>
    c.json(await listCategories(c.env.DB, c.get('user').id)),
  );

  app.post('/api/categories', requireApproved, async (c) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return apiError(c, 'bad_request', 400);
    return c.json(await createCategory(c.env.DB, c.get('user').id, parsed.data.name), 201);
  });

  app.put('/api/categories/:id', requireApproved, async (c) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return apiError(c, 'bad_request', 400);
    const ok = await renameCategory(c.env.DB, c.get('user').id, c.req.param('id'), parsed.data.name);
    return ok ? c.body(null, 204) : apiError(c, 'not_found', 404);
  });

  app.delete('/api/categories/:id', requireApproved, async (c) => {
    const ok = await deleteCategory(c.env.DB, c.get('user').id, c.req.param('id'));
    return ok ? c.body(null, 204) : apiError(c, 'not_found', 404);
  });
}
