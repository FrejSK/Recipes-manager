import { ERROR_STATUS, ExtractRequestSchema } from '@recipes/core';
import type { Hono } from 'hono';

import type { AppEnv } from '../env';
import { errorInfo } from '../extract/log';
import { apiError } from '../http';
import { takeExtractQuota } from '../limits';
import { requireApproved } from '../middleware';

const DEFAULT_USER_LIMIT = 20;
const DEFAULT_TOTAL_LIMIT = 100;

function limitOf(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isNaN(n) ? fallback : n;
}

export function registerExtractRoutes(app: Hono<AppEnv>): void {
  app.post('/api/extract', requireApproved, async (c) => {
    let json: unknown;
    try {
      json = JSON.parse(await c.req.text());
    } catch {
      return apiError(c, 'bad_request', 400);
    }
    const parsed = ExtractRequestSchema.safeParse(json);
    if (!parsed.success) return apiError(c, 'bad_request', 400);

    const deps = c.get('deps');
    const userLimit = limitOf(c.env.USER_DAILY_EXTRACT_LIMIT, DEFAULT_USER_LIMIT);
    const totalLimit = limitOf(c.env.TOTAL_DAILY_EXTRACT_LIMIT, DEFAULT_TOTAL_LIMIT);
    if (!(await takeExtractQuota(c.env.DB, c.get('user').id, userLimit, totalLimit, deps.now()))) {
      return apiError(c, 'rate_limited', 429);
    }

    try {
      const result = await deps.makeExtractor(c.env)(parsed.data);
      if (result.ok) return c.json(result.data, 200);
      return apiError(c, result.error, ERROR_STATUS[result.error]);
    } catch (err) {
      console.error('extract_failed', errorInfo(err));
      return apiError(c, 'ai_failed', 502);
    }
  });
}
