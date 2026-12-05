import type { Hono } from 'hono';

import type { AppEnv, Env } from '../../src/worker/env';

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
