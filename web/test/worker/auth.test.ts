import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/worker/app';
import { PASSWORD_ITERATIONS } from '../../src/worker/crypto';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const reg = { email: 'jana@gmail.com', name: 'Jana', password: 'password1' };

function cookieOf(res: Response): string {
  const sc = res.headers.get('Set-Cookie') ?? '';
  return sc.split(';')[0];
}

describe('register', () => {
  it('creates a pending account with a session cookie', async () => {
    const { env } = makeEnv();
    const res = await call(createApp(), env, 'POST', '/api/auth/register', { json: reg });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'pending', isAdmin: false, email: 'jana@gmail.com' });
    const sc = res.headers.get('Set-Cookie') ?? '';
    expect(sc).toContain('sid=');
    expect(sc).toContain('HttpOnly');
    expect(sc).toContain('Secure');
    expect(sc).toContain('SameSite=Lax');
    const me = await call(createApp(), env, 'GET', '/api/me', { cookie: cookieOf(res) });
    expect(me.status).toBe(200);
  });

  it('normalizes the e-mail so login works with another spelling', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const r = await call(app, env, 'POST', '/api/auth/register', {
      json: { ...reg, email: ' Jana@Gmail.COM ' },
    });
    expect(r.status).toBe(201);
    const l = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: 'jana@gmail.com', password: reg.password },
    });
    expect(l.status).toBe(200);
  });

  it('rejects a duplicate e-mail however written', async () => {
    const { env } = makeEnv();
    const app = createApp();
    await call(app, env, 'POST', '/api/auth/register', { json: reg });
    const res = await call(app, env, 'POST', '/api/auth/register', {
      json: { ...reg, email: 'JANA@gmail.com ' },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'email_taken' });
  });

  it('returns email_taken for an account in any status', async () => {
    const { env } = makeEnv();
    await signIn(env, { email: 'blocked@x.sk', status: 'blocked' });
    const res = await call(createApp(), env, 'POST', '/api/auth/register', {
      json: { ...reg, email: 'blocked@x.sk' },
    });
    expect(res.status).toBe(409);
  });

  it('rejects a weak password', async () => {
    const { env } = makeEnv();
    const res = await call(createApp(), env, 'POST', '/api/auth/register', {
      json: { ...reg, password: '1234567' },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'weak_password' });
  });

  it('rejects bad shapes with bad_request', async () => {
    const { env } = makeEnv();
    const app = createApp();
    for (const json of [
      { ...reg, email: 'not-an-email' },
      { ...reg, name: '   ' },
      { ...reg, name: 'x'.repeat(101) },
      { email: reg.email },
      { ...reg, email: 'bad', password: '1' },
    ]) {
      const res = await call(app, env, 'POST', '/api/auth/register', { json });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_request' });
    }
  });

  it('registering ADMIN_EMAIL by password is pending without admin rights', async () => {
    const { env } = makeEnv();
    const res = await call(createApp(), env, 'POST', '/api/auth/register', {
      json: { ...reg, email: env.ADMIN_EMAIL },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ status: 'pending', isAdmin: false });
  });
});

describe('login', () => {
  it('re-hashes a password stored with an outdated iteration count', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env, { email: 'old@example.com', password: 'password1' });
    const read = () =>
      env.DB.prepare('SELECT password_hash AS h FROM users WHERE id = ?').bind(u.user.id).first<{ h: string }>();
    expect((await read())!.h.startsWith('pbkdf2-sha256$1000$')).toBe(true);
    const res = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: 'old@example.com', password: 'password1' },
    });
    expect(res.status).toBe(200);
    const after = (await read())!.h;
    expect(after.startsWith(`pbkdf2-sha256$${PASSWORD_ITERATIONS}$`)).toBe(true);
    const again = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: 'old@example.com', password: 'password1' },
    });
    expect(again.status).toBe(200);
    expect((await read())!.h).toBe(after);
  });

  it('rejects wrong password, unknown e-mail and Google-only accounts identically', async () => {
    const { env } = makeEnv();
    await signIn(env, { email: 'p@x.sk', password: 'password1' });
    await signIn(env, { email: 'g@x.sk', google: true });
    const app = createApp();
    for (const email of ['p@x.sk', 'nobody@x.sk', 'g@x.sk']) {
      const res = await call(app, env, 'POST', '/api/auth/login', {
        json: { email, password: 'wrong-password' },
      });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'invalid_credentials' });
    }
    const res = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: 'g@x.sk', password: 'password1' },
    });
    expect(res.status).toBe(401);
  });

  it('locks after 10 failures and unlocks after 15 minutes', async () => {
    const { env } = makeEnv();
    await signIn(env, { email: 'p@x.sk', password: 'password1' });
    let now = new Date('2026-01-01T10:00:00Z');
    const app = createApp({ now: () => now });
    const login = (password: string) =>
      call(app, env, 'POST', '/api/auth/login', { json: { email: 'p@x.sk', password } });
    for (let i = 0; i < 10; i++) expect((await login('wrong-password')).status).toBe(401);
    const locked = await login('password1');
    expect(locked.status).toBe(429);
    expect(await locked.json()).toEqual({ error: 'too_many_attempts' });
    now = new Date(now.getTime() + 15 * 60_000);
    expect((await login('password1')).status).toBe(200);
  });

  it('a successful login clears the failure counter', async () => {
    const { env } = makeEnv();
    await signIn(env, { email: 'p@x.sk', password: 'password1' });
    const app = createApp();
    const login = (password: string) =>
      call(app, env, 'POST', '/api/auth/login', { json: { email: 'p@x.sk', password } });
    for (let i = 0; i < 9; i++) await login('wrong-password');
    expect((await login('password1')).status).toBe(200);
    for (let i = 0; i < 9; i++) await login('wrong-password');
    expect((await login('password1')).status).toBe(200);
  });

  it('lets pending, rejected and blocked users log in', async () => {
    const { env } = makeEnv();
    const app = createApp();
    for (const status of ['pending', 'rejected', 'blocked'] as const) {
      await signIn(env, { email: `${status}@x.sk`, status, password: 'password1' });
      const res = await call(app, env, 'POST', '/api/auth/login', {
        json: { email: `${status}@x.sk`, password: 'password1' },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status });
    }
  });
});

describe('logout and me', () => {
  it('logout clears the cookie and invalidates the session', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const { cookie } = await signIn(env);
    const res = await call(app, env, 'POST', '/api/auth/logout', { cookie });
    expect(res.status).toBe(204);
    expect(res.headers.get('Set-Cookie')).toMatch(/sid=;.*Max-Age=0/);
    expect((await call(app, env, 'GET', '/api/me', { cookie })).status).toBe(401);
  });

  it('logout and me require a user', async () => {
    const { env } = makeEnv();
    const app = createApp();
    expect((await call(app, env, 'POST', '/api/auth/logout')).status).toBe(401);
    expect((await call(app, env, 'GET', '/api/me')).status).toBe(401);
  });

  it('me works for non-approved users', async () => {
    const { env } = makeEnv();
    const { cookie } = await signIn(env, { status: 'pending' });
    const res = await call(createApp(), env, 'GET', '/api/me', { cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'pending', pendingCount: 0 });
  });

  it('pendingCount counts pending users for the admin only', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const admin = await signIn(env, { email: env.ADMIN_EMAIL, google: true });
    const user = await signIn(env, { status: 'approved' });
    await signIn(env, { status: 'pending' });
    await signIn(env, { status: 'pending' });
    const a = await call(app, env, 'GET', '/api/me', { cookie: admin.cookie });
    expect(await a.json()).toMatchObject({ isAdmin: true, pendingCount: 2 });
    const u = await call(app, env, 'GET', '/api/me', { cookie: user.cookie });
    expect(await u.json()).toMatchObject({ isAdmin: false, pendingCount: 0 });
  });
});
