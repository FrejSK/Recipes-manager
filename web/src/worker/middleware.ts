import type { MiddlewareHandler } from 'hono';

import type { AppEnv } from './env';
import { apiError } from './http';

/** Každá požiadavka na /api/* okrem GET musí mať X-Requested-With: recepty. */
export const csrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('X-Requested-With') !== 'recepty') {
    return apiError(c, 'forbidden', 403);
  }
  await next();
};
