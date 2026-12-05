import type { Context } from 'hono';

import type { ApiErrorCode } from '../shared/api-types';
import type { AppEnv } from './env';

export function apiError(c: Context<AppEnv>, code: ApiErrorCode, status: number): Response {
  return c.json({ error: code }, status as 400);
}
