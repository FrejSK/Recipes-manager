import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/worker/app';
import { sha256Hex } from '../../src/worker/crypto';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const ADMIN = 'admin@example.com';

async function setup() {
  const { env } = makeEnv();
  env.ADMIN_EMAIL = ADMIN;
  const admin = await signIn(env, { email: ADMIN, google: true });
  return { env, admin, app: createApp() };
}

async function count(env: { DB: D1Database }, sql: string, ...args: unknown[]) {
  const r = await env.DB.prepare(sql)
    .bind(...args)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

describe('admin access', () => {
  it('rejects non-admins and pending admin e-mail without Google', async () => {
    const { env, app } = await setup();
    const user = await signIn(env);
    expect((await call(app, env, 'GET', '/api/admin/users', { cookie: user.cookie })).status).toBe(403);
    const { env: env2 } = makeEnv();
    env2.ADMIN_EMAIL = ADMIN;
    const pend = await signIn(env2, { email: ADMIN, status: 'pending' });
    expect((await call(app, env2, 'GET', '/api/admin/users', { cookie: pend.cookie })).status).toBe(403);
  });
});

describe('transitions', () => {
  it('approves a pending user and seeds 7 categories once', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env, { status: 'pending' });
    const r = await call(app, env, 'POST', `/api/admin/users/${u.user.id}/approve`, {
      cookie: admin.cookie,
    });
    expect(r.status).toBe(200);
    const row = await env.DB.prepare('SELECT status, approved_at FROM users WHERE id = ?')
      .bind(u.user.id)
      .first<{ status: string; approved_at: string | null }>();
    expect(row?.status).toBe('approved');
    expect(row?.approved_at).not.toBeNull();
    expect(await count(env, 'SELECT COUNT(*) AS n FROM categories WHERE user_id = ?', u.user.id)).toBe(7);
    await call(app, env, 'POST', `/api/admin/users/${u.user.id}/block`, { cookie: admin.cookie });
    await call(app, env, 'POST', `/api/admin/users/${u.user.id}/approve`, { cookie: admin.cookie });
    expect(await count(env, 'SELECT COUNT(*) AS n FROM categories WHERE user_id = ?', u.user.id)).toBe(7);
  });

  it('approving an approved user is 409', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env);
    const r = await call(app, env, 'POST', `/api/admin/users/${u.user.id}/approve`, {
      cookie: admin.cookie,
    });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: 'invalid_transition' });
  });

  it('reject pending logs the user out immediately', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env, { status: 'pending' });
    expect((await call(app, env, 'GET', '/api/me', { cookie: u.cookie })).status).toBe(200);
    const r = await call(app, env, 'POST', `/api/admin/users/${u.user.id}/reject`, {
      cookie: admin.cookie,
    });
    expect(r.status).toBe(200);
    expect((await call(app, env, 'GET', '/api/me', { cookie: u.cookie })).status).toBe(401);
  });

  it('block approved invalidates the session; reject approved is 409', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env);
    const bad = await call(app, env, 'POST', `/api/admin/users/${u.user.id}/reject`, {
      cookie: admin.cookie,
    });
    expect(bad.status).toBe(409);
    expect(await bad.json()).toEqual({ error: 'invalid_transition' });
    const r = await call(app, env, 'POST', `/api/admin/users/${u.user.id}/block`, {
      cookie: admin.cookie,
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ status: 'blocked' });
    expect((await call(app, env, 'GET', '/api/me', { cookie: u.cookie })).status).toBe(401);
  });

  it('block also deletes pending reset tokens', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env);
    await call(app, env, 'POST', `/api/admin/users/${u.user.id}/reset-link`, { cookie: admin.cookie });
    expect(await count(env, 'SELECT COUNT(*) AS n FROM reset_tokens WHERE user_id = ?', u.user.id)).toBe(1);
    await call(app, env, 'POST', `/api/admin/users/${u.user.id}/block`, { cookie: admin.cookie });
    expect(await count(env, 'SELECT COUNT(*) AS n FROM reset_tokens WHERE user_id = ?', u.user.id)).toBe(0);
  });

  it('admin cannot act on self; unknown id is 404', async () => {
    const { env, admin, app } = await setup();
    for (const a of ['approve', 'reject', 'block', 'reset-link']) {
      const r = await call(app, env, 'POST', `/api/admin/users/${admin.user.id}/${a}`, {
        cookie: admin.cookie,
      });
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: 'cannot_change_self' });
    }
    const r = await call(app, env, 'POST', '/api/admin/users/nope/approve', { cookie: admin.cookie });
    expect(r.status).toBe(404);
  });
});

describe('list', () => {
  it('pending first (newest first), then by name; counts and flags', async () => {
    const { env, admin, app } = await setup();
    const mk = async (
      name: string,
      status: 'pending' | 'approved',
      createdAt: string,
      o: { google?: boolean; password?: string } = {},
    ) => {
      const s = await signIn(env, { status, ...o });
      await env.DB.prepare('UPDATE users SET name = ?, created_at = ? WHERE id = ?')
        .bind(name, createdAt, s.user.id)
        .run();
      return s.user;
    };
    await mk('zoe', 'approved', '2026-01-01T00:00:00.000Z', { password: 'password1' });
    const bob = await mk('bob', 'approved', '2026-01-02T00:00:00.000Z', { google: true });
    await mk('old', 'pending', '2026-02-01T00:00:00.000Z');
    await mk('new', 'pending', '2026-03-01T00:00:00.000Z');
    for (const id of ['a', 'b']) {
      await env.DB.prepare(
        "INSERT INTO recipes (id, user_id, title, ingredient_groups, steps, source_images, created_at, updated_at) VALUES (?, ?, 't', '[]', '[]', '[]', 'x', 'x')",
      )
        .bind(id, bob.id)
        .run();
    }
    const r = await call(app, env, 'GET', '/api/admin/users', { cookie: admin.cookie });
    expect(r.status).toBe(200);
    const list = (await r.json()) as {
      name: string;
      recipeCount: number;
      hasGoogle: boolean;
      hasPassword: boolean;
    }[];
    expect(list.map((u) => u.name)).toEqual(['new', 'old', 'bob', 'Test User', 'zoe']);
    expect(list[2]).toMatchObject({ recipeCount: 2, hasGoogle: true, hasPassword: false });
    expect(list[4]).toMatchObject({ recipeCount: 0, hasGoogle: false, hasPassword: true });
  });
});

describe('reset link', () => {
  async function link(
    env: Parameters<typeof call>[1],
    app: ReturnType<typeof createApp>,
    cookie: string,
    id: string,
  ) {
    const r = await call(app, env, 'POST', `/api/admin/users/${id}/reset-link`, { cookie });
    expect(r.status).toBe(200);
    const { url } = (await r.json()) as { url: string };
    expect(url.startsWith('http://localhost/nove-heslo/')).toBe(true);
    return url.split('/').pop() as string;
  }

  it('resets the password, revokes sessions, is single-use', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env, { password: 'oldpassword1' });
    const token = await link(env, app, admin.cookie, u.user.id);
    const stored = await env.DB.prepare('SELECT token_hash, expires_at FROM reset_tokens WHERE user_id = ?')
      .bind(u.user.id)
      .first<{ token_hash: string; expires_at: string }>();
    expect(stored?.token_hash).toBe(await sha256Hex(token));
    const delta = new Date(stored?.expires_at ?? '').getTime() - Date.now();
    expect(Math.abs(delta - 24 * 3600 * 1000)).toBeLessThan(60_000);

    const r = await call(app, env, 'POST', '/api/auth/reset', {
      json: { token, password: 'brandnew123' },
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: u.user.id, hasPassword: true });
    const newCookie = (r.headers.get('Set-Cookie') ?? '').split(';')[0];
    expect(newCookie).toContain('sid=');
    expect((await call(app, env, 'GET', '/api/me', { cookie: u.cookie })).status).toBe(401);
    expect((await call(app, env, 'GET', '/api/me', { cookie: newCookie })).status).toBe(200);
    const login = await call(app, env, 'POST', '/api/auth/login', {
      json: { email: u.user.email, password: 'brandnew123' },
    });
    expect(login.status).toBe(200);
    const again = await call(app, env, 'POST', '/api/auth/reset', {
      json: { token, password: 'another1234' },
    });
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ error: 'invalid_token' });
  });

  it('a new link replaces the previous one', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env, { password: 'oldpassword1' });
    const t1 = await link(env, app, admin.cookie, u.user.id);
    await link(env, app, admin.cookie, u.user.id);
    expect(await count(env, 'SELECT COUNT(*) AS n FROM reset_tokens WHERE user_id = ?', u.user.id)).toBe(1);
    const r = await call(app, env, 'POST', '/api/auth/reset', {
      json: { token: t1, password: 'brandnew123' },
    });
    expect(r.status).toBe(400);
  });

  it('expires after 24 h and deletes the row', async () => {
    const { env, admin } = await setup();
    const u = await signIn(env, { password: 'oldpassword1' });
    const t0 = new Date();
    const token = await link(env, createApp({ now: () => t0 }), admin.cookie, u.user.id);
    const later = createApp({ now: () => new Date(t0.getTime() + 25 * 3600 * 1000) });
    const r = await call(later, env, 'POST', '/api/auth/reset', {
      json: { token, password: 'brandnew123' },
    });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'invalid_token' });
    expect(await count(env, 'SELECT COUNT(*) AS n FROM reset_tokens')).toBe(0);
  });

  it('weak password keeps the token; a bad token wins over a weak password', async () => {
    const { env, admin, app } = await setup();
    const u = await signIn(env, { password: 'oldpassword1' });
    const token = await link(env, app, admin.cookie, u.user.id);
    const weak = await call(app, env, 'POST', '/api/auth/reset', { json: { token, password: 'short' } });
    expect(weak.status).toBe(400);
    expect(await weak.json()).toEqual({ error: 'weak_password' });
    const bad = await call(app, env, 'POST', '/api/auth/reset', {
      json: { token: 'nope', password: 'short' },
    });
    expect(await bad.json()).toEqual({ error: 'invalid_token' });
    const ok = await call(app, env, 'POST', '/api/auth/reset', {
      json: { token, password: 'brandnew123' },
    });
    expect(ok.status).toBe(200);
  });

  it('only approved users get a link; a blocked user token is invalid', async () => {
    const { env, admin, app } = await setup();
    const p = await signIn(env, { status: 'pending' });
    const r = await call(app, env, 'POST', `/api/admin/users/${p.user.id}/reset-link`, {
      cookie: admin.cookie,
    });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: 'invalid_transition' });
    const u = await signIn(env);
    const token = await link(env, app, admin.cookie, u.user.id);
    await env.DB.prepare("UPDATE users SET status = 'blocked' WHERE id = ?").bind(u.user.id).run();
    const res = await call(app, env, 'POST', '/api/auth/reset', {
      json: { token, password: 'brandnew123' },
    });
    expect(await res.json()).toEqual({ error: 'invalid_token' });
  });
});
