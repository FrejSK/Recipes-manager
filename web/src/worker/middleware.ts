import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';

import type { AppEnv } from './env';
import { apiError } from './http';
import { getSession, SESSION_COOKIE, sessionCookie } from './sessions';
import { finishManualApproval, isAdmin } from './users-repo';

/** Každá požiadavka na /api/* okrem GET musí mať X-Requested-With: recepty. */
export const csrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('X-Requested-With') !== 'recepty') {
    return apiError(c, 'forbidden', 403);
  }
  await next();
};

/** Sets `user` and `sessionHash` when the sid cookie holds a valid session; never rejects. */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const now = c.get('deps').now();
    const session = await getSession(c.env.DB, token, now);
    if (session) {
      c.set('user', await finishManualApproval(c.env.DB, session.user, now));
      c.set('sessionHash', session.tokenHash);
      if (session.renewed) c.header('Set-Cookie', sessionCookie(token, now), { append: true });
    }
  }
  await next();
};

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user')) return apiError(c, 'unauthorized', 401);
  await next();
};

export const requireApproved: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user');
  if (!user) return apiError(c, 'unauthorized', 401);
  if (user.status !== 'approved') return apiError(c, 'forbidden', 403);
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user');
  if (!user) return apiError(c, 'unauthorized', 401);
  if (!isAdmin(user, c.env.ADMIN_EMAIL)) {
    return apiError(c, 'forbidden', 403);
  }
  await next();
};
