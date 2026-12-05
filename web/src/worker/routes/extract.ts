import { ExtractRequestSchema } from '@recipes/core';
import type { Hono } from 'hono';

import type { AppEnv } from '../env';
import { apiError } from '../http';
import { takeExtractQuota } from '../limits';
import { requireApproved } from '../middleware';

const DEFAULT_DAILY_LIMIT = 20;

export function registerExtractRoutes(app: Hono<AppEnv>): void {
  app.post('/api/extract', requireApproved, async (c) => {
    const parsed = ExtractRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return apiError(c, 'bad_request', 400);

    const parsedLimit = Number.parseInt(c.env.USER_DAILY_EXTRACT_LIMIT, 10);
    const limit = Number.isNaN(parsedLimit) ? DEFAULT_DAILY_LIMIT : parsedLimit;
    if (!(await takeExtractQuota(c.env.DB, c.get('user').id, limit, c.get('deps').now()))) {
      return apiError(c, 'rate_limited', 429);
    }

    try {
      const upstream = await c.env.EXTRACT.fetch('https://recepty-extract/extract', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${c.env.EXTRACT_APP_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(parsed.data),
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (err) {
      console.error('extract upstream failed', err);
      return apiError(c, 'ai_failed', 502);
    }
  });
}
