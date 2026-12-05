import type { Hono } from 'hono';

import type { UserStatus } from '../../src/shared/api-types';
import { hashPassword } from '../../src/worker/crypto';
import type { AppEnv, Env } from '../../src/worker/env';
import { createSession } from '../../src/worker/sessions';
import { insertUser, type UserRow } from '../../src/worker/users-repo';

export type CallOpts = { cookie?: string; json?: unknown; form?: FormData; csrf?: boolean };

export function call(
  app: Hono<AppEnv>,
  env: Env,
  method: string,
  path: string,
  opts: CallOpts = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.csrf !== false) headers['X-Requested-With'] = 'recepty';
  if (opts.cookie) headers.Cookie = opts.cookie;
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = opts.form;
  }
  return Promise.resolve(app.request(`http://localhost${path}`, { method, headers, body }, env));
}

export async function signIn(
  env: Env,
  opts: { email?: string; status?: UserStatus; password?: string; manuallyApproved?: boolean } = {},
): Promise<{ user: UserRow; cookie: string }> {
  const now = new Date();
  const status = opts.status ?? 'approved';
  const user = await insertUser(env.DB, {
    email: opts.email ?? `user-${crypto.randomUUID()}@example.com`,
    name: 'Test User',
    passwordHash: opts.password ? await hashPassword(opts.password, 1000) : null,
    status,
    createdAt: now.toISOString(),
    // manuallyApproved: as left by the documented SQL approval (approved, approved_at empty)
    approvedAt: status === 'approved' && !opts.manuallyApproved ? now.toISOString() : null,
  });
  const token = await createSession(env.DB, user.id, now);
  return { user, cookie: `sid=${token}` };
}
