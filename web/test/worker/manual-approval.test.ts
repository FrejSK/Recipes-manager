import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/worker/app';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const ADMIN = 'admin@example.com';

async function n(env: { DB: D1Database }, sql: string, ...args: unknown[]) {
  return (await env.DB.prepare(sql).bind(...args).first<{ n: number }>())?.n ?? 0;
}

describe('manual SQL approval', () => {
  it('login finishes the approval: approved_at set, 7 default categories, admin rights', async () => {
    const { env } = makeEnv();
    env.ADMIN_EMAIL = ADMIN;
    const now = new Date('2026-12-05T12:00:00.000Z');
    const app = createApp({ now: () => now });
    const u = await signIn(env, { email: ADMIN, password: 'password1', manuallyApproved: true });
    expect(await n(env, 'SELECT COUNT(*) AS n FROM categories WHERE user_id = ?', u.user.id)).toBe(0);
    const res = await call(app, env, 'POST', '/api/auth/login', { json: { email: ADMIN, password: 'password1' } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'approved', isAdmin: true });
    const row = await env.DB.prepare('SELECT approved_at FROM users WHERE id = ?')
      .bind(u.user.id)
      .first<{ approved_at: string | null }>();
    expect(row?.approved_at).toBe(now.toISOString());
    expect(await n(env, 'SELECT COUNT(*) AS n FROM categories WHERE user_id = ?', u.user.id)).toBe(7);
  });

  it('an ordinary authenticated request finishes it too, and only once', async () => {
    const { env } = makeEnv();
    env.ADMIN_EMAIL = ADMIN;
    const app = createApp();
    const u = await signIn(env, { email: ADMIN, manuallyApproved: true });
    const me = await call(app, env, 'GET', '/api/me', { cookie: u.cookie });
    expect(await me.json()).toMatchObject({ isAdmin: true });
    const first = await env.DB.prepare('SELECT approved_at FROM users WHERE id = ?')
      .bind(u.user.id)
      .first<{ approved_at: string }>();
    expect(first?.approved_at).toBeTruthy();
    await env.DB.prepare('DELETE FROM categories WHERE user_id = ?').bind(u.user.id).run();
    await call(app, env, 'GET', '/api/me', { cookie: u.cookie });
    expect(await n(env, 'SELECT COUNT(*) AS n FROM categories WHERE user_id = ?', u.user.id)).toBe(0);
    const second = await env.DB.prepare('SELECT approved_at FROM users WHERE id = ?')
      .bind(u.user.id)
      .first<{ approved_at: string }>();
    expect(second?.approved_at).toBe(first?.approved_at);
  });

  it('two simultaneous first requests seed the default categories exactly once', async () => {
    const { env } = makeEnv();
    env.ADMIN_EMAIL = ADMIN;
    const app = createApp();
    const u = await signIn(env, { email: ADMIN, manuallyApproved: true });
    await Promise.all([
      call(app, env, 'GET', '/api/me', { cookie: u.cookie }),
      call(app, env, 'GET', '/api/me', { cookie: u.cookie }),
    ]);
    expect(await n(env, 'SELECT COUNT(*) AS n FROM categories WHERE user_id = ?', u.user.id)).toBe(7);
  });

  it('pending account with ADMIN_EMAIL is not admin and gets 403 on the admin API', async () => {
    const { env } = makeEnv();
    env.ADMIN_EMAIL = ADMIN;
    const app = createApp();
    const u = await signIn(env, { email: ADMIN, status: 'pending' });
    const me = await call(app, env, 'GET', '/api/me', { cookie: u.cookie });
    expect(await me.json()).toMatchObject({ status: 'pending', isAdmin: false });
    expect((await call(app, env, 'GET', '/api/admin/users', { cookie: u.cookie })).status).toBe(403);
  });

  it('registering with ADMIN_EMAIL is an ordinary pending request', async () => {
    const { env } = makeEnv();
    env.ADMIN_EMAIL = ADMIN;
    const res = await call(createApp(), env, 'POST', '/api/auth/register', {
      json: { email: ADMIN, name: 'A', password: 'password1' },
    });
    expect(await res.json()).toMatchObject({ status: 'pending', isAdmin: false });
  });

  it('approved non-admin e-mail gets 403 on the admin API', async () => {
    const { env } = makeEnv();
    env.ADMIN_EMAIL = ADMIN;
    const u = await signIn(env, { email: 'other@example.com', manuallyApproved: true });
    expect((await call(createApp(), env, 'GET', '/api/admin/users', { cookie: u.cookie })).status).toBe(403);
  });
});
