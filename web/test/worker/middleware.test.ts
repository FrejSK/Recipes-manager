import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/worker/app';
import { requireAdmin, requireApproved, requireUser } from '../../src/worker/middleware';
import { call, signIn } from './helpers';
import { makeEnv } from './fakes';

function testApp(now?: () => Date) {
  return createApp(now ? { now } : {}, (app) => {
    app.get('/api/t/user', requireUser, (c) => c.json({ id: c.get('user').id }));
    app.get('/api/t/approved', requireApproved, (c) => c.json({ ok: true }));
    app.get('/api/t/admin', requireAdmin, (c) => c.json({ ok: true }));
  });
}

describe('middleware', () => {
  it('chránená routa bez cookie → 401 unauthorized', async () => {
    const { env } = makeEnv();
    const res = await call(testApp(), env, 'GET', '/api/t/user');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
  });

  it('neplatná cookie → 401', async () => {
    const { env } = makeEnv();
    const res = await call(testApp(), env, 'GET', '/api/t/user', { cookie: 'sid=bogus' });
    expect(res.status).toBe(401);
  });

  it('platná cookie → 200 a user je nastavený', async () => {
    const { env } = makeEnv();
    const { user, cookie } = await signIn(env, {});
    const res = await call(testApp(), env, 'GET', '/api/t/user', { cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: user.id });
  });

  it('pending na requireApproved → 403, approved → 200', async () => {
    const { env } = makeEnv();
    const pending = await signIn(env, { status: 'pending' });
    const approved = await signIn(env, { status: 'approved' });
    const r1 = await call(testApp(), env, 'GET', '/api/t/approved', { cookie: pending.cookie });
    expect(r1.status).toBe(403);
    expect(await r1.json()).toEqual({ error: 'forbidden' });
    const r2 = await call(testApp(), env, 'GET', '/api/t/approved', { cookie: approved.cookie });
    expect(r2.status).toBe(200);
  });

  it.each(['blocked', 'rejected'] as const)(
    '%s používateľ: requireApproved → 403, requireUser → 200',
    async (status) => {
      const { env } = makeEnv();
      const { cookie } = await signIn(env, { status });
      expect((await call(testApp(), env, 'GET', '/api/t/approved', { cookie })).status).toBe(403);
      expect((await call(testApp(), env, 'GET', '/api/t/user', { cookie })).status).toBe(200);
    },
  );

  it.each(['blocked', 'rejected', 'pending'] as const)(
    '%s admin-email s Google → requireAdmin 403',
    async (status) => {
      const { env } = makeEnv();
      const { cookie } = await signIn(env, { email: 'admin@example.com', google: true, status });
      expect((await call(testApp(), env, 'GET', '/api/t/admin', { cookie })).status).toBe(403);
    },
  );

  it('ne-admin na requireAdmin → 403, admin s Google → 200', async () => {
    const { env } = makeEnv();
    const user = await signIn(env, { email: 'x@example.com' });
    const noGoogle = await signIn(env, { email: 'admin@example.com' });
    expect((await call(testApp(), env, 'GET', '/api/t/admin', { cookie: user.cookie })).status).toBe(403);
    expect((await call(testApp(), env, 'GET', '/api/t/admin', { cookie: noGoogle.cookie })).status).toBe(403);
    await env.DB.prepare("UPDATE users SET google_sub = 'g' WHERE id = ?").bind(noGoogle.user.id).run();
    expect((await call(testApp(), env, 'GET', '/api/t/admin', { cookie: noGoogle.cookie })).status).toBe(200);
  });

  it('po obnovení session sa znova nastaví cookie sid', async () => {
    const { env } = makeEnv();
    const { cookie } = await signIn(env, {});
    const later = () => new Date(Date.now() + 25 * 3600_000);
    const res = await call(testApp(later), env, 'GET', '/api/t/user', { cookie });
    expect(res.status).toBe(200);
    const set = res.headers.get('Set-Cookie') ?? '';
    expect(set).toContain(`${cookie}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`);
    const again = await call(testApp(later), env, 'GET', '/api/t/user', { cookie });
    expect(again.headers.get('Set-Cookie')).toBeNull();
  });
});
