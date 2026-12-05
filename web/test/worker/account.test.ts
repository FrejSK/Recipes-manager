import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/worker/app';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const url = '/api/account/password';

describe('change password', () => {
  it('requires the correct current password', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env, { password: 'oldpassword1' });
    const missing = await call(app, env, 'POST', url, {
      cookie: u.cookie,
      json: { newPassword: 'brandnew123' },
    });
    expect(missing.status).toBe(401);
    const wrong = await call(app, env, 'POST', url, {
      cookie: u.cookie,
      json: { currentPassword: 'wrongwrong1', newPassword: 'brandnew123' },
    });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: 'invalid_credentials' });
  });

  it('rejects a weak new password', async () => {
    const { env } = makeEnv();
    const u = await signIn(env, { password: 'oldpassword1' });
    const r = await call(createApp(), env, 'POST', url, {
      cookie: u.cookie,
      json: { currentPassword: 'oldpassword1', newPassword: 'short' },
    });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'weak_password' });
  });

  it('changes the password, keeps the current session, drops others', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env, { password: 'oldpassword1' });
    const other = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: u.user.email, password: 'oldpassword1' },
    });
    const otherCookie = (other.headers.get('Set-Cookie') ?? '').split(';')[0];
    const r = await call(app, env, 'POST', url, {
      cookie: u.cookie,
      json: { currentPassword: 'oldpassword1', newPassword: 'brandnew123' },
    });
    expect(r.status).toBe(204);
    expect((await call(app, env, 'GET', '/api/me', { cookie: u.cookie })).status).toBe(200);
    expect((await call(app, env, 'GET', '/api/me', { cookie: otherCookie })).status).toBe(401);
    const login = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: u.user.email, password: 'brandnew123' },
    });
    expect(login.status).toBe(200);
  });

  it('lets a Google-only account set a password without currentPassword', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env, { google: true });
    const r = await call(app, env, 'POST', url, {
      cookie: u.cookie,
      json: { newPassword: 'brandnew123' },
    });
    expect(r.status).toBe(204);
    const login = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: u.user.email, password: 'brandnew123' },
    });
    expect(login.status).toBe(200);
  });

  it('locks after 10 wrong current passwords until the window passes', async () => {
    const { env } = makeEnv();
    const t0 = new Date();
    const u = await signIn(env, { password: 'oldpassword1' });
    const body = (p: string) => ({
      cookie: u.cookie,
      json: { currentPassword: p, newPassword: 'brandnew123' },
    });
    const app = createApp({ now: () => t0 });
    for (let i = 0; i < 10; i++) {
      expect((await call(app, env, 'POST', url, body('wrongwrong1'))).status).toBe(401);
    }
    const locked = await call(app, env, 'POST', url, body('oldpassword1'));
    expect(locked.status).toBe(429);
    expect(await locked.json()).toEqual({ error: 'too_many_attempts' });
    const later = createApp({ now: () => new Date(t0.getTime() + 16 * 60 * 1000) });
    expect((await call(later, env, 'POST', url, body('oldpassword1'))).status).toBe(204);
  });

  it('deletes outstanding reset tokens', async () => {
    const { env } = makeEnv();
    const u = await signIn(env, { password: 'oldpassword1' });
    await env.DB.prepare('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind('h', u.user.id, '2999-01-01T00:00:00.000Z')
      .run();
    const r = await call(createApp(), env, 'POST', url, {
      cookie: u.cookie,
      json: { currentPassword: 'oldpassword1', newPassword: 'brandnew123' },
    });
    expect(r.status).toBe(204);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM reset_tokens').first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it('is only for approved users', async () => {
    const { env } = makeEnv();
    const u = await signIn(env, { status: 'pending', password: 'oldpassword1' });
    const r = await call(createApp(), env, 'POST', url, {
      cookie: u.cookie,
      json: { newPassword: 'brandnew123' },
    });
    expect(r.status).toBe(403);
  });
});
