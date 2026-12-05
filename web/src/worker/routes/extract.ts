import { ExtractRequestSchema } from '@recipes/core';
import type { Hono } from 'hono';

import type { AppEnv } from '../env';
import { apiError } from '../http';
import { takeExtractQuota } from '../limits';
import { requireApproved } from '../middleware';

const DEFAULT_DAILY_LIMIT = 20;
// Upstream error codes meaningful to the web client. Anything else (notably 401
// "unauthorized" caused by a bad EXTRACT_APP_TOKEN) must not reach the client,
// which would treat a 401 as an expired session.
const FORWARDED_ERRORS = new Set(['not_a_recipe', 'url_unreadable', 'rate_limited', 'bad_request', 'ai_failed']);

export function registerExtractRoutes(app: Hono<AppEnv>): void {
  app.post('/api/extract', requireApproved, async (c) => {
    const rawBody = await c.req.text();
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return apiError(c, 'bad_request', 400);
    }
    const parsed = ExtractRequestSchema.safeParse(json);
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
        body: rawBody,
      });
      const text = await upstream.text();
      const headers = { 'Content-Type': 'application/json' };
      if (upstream.status === 200) return new Response(text, { status: 200, headers });
      let code: unknown;
      try {
        code = (JSON.parse(text) as { error?: unknown } | null)?.error;
      } catch {
        code = undefined;
      }
      if (typeof code === 'string' && FORWARDED_ERRORS.has(code)) {
        return new Response(text, { status: upstream.status, headers });
      }
      console.error('extract upstream returned unexpected status', upstream.status);
      return apiError(c, 'ai_failed', 502);
    } catch (err) {
      console.error('extract upstream failed', err);
      return apiError(c, 'ai_failed', 502);
    }
  });
}
