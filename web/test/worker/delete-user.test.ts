import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/worker/app';
import { findUserById, isAdmin, type UserRow } from '../../src/worker/users-repo';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const user = (email: string, status: UserRow['status'] = 'approved'): UserRow => ({
  id: 'u', email, name: 'n', passwordHash: null, status, createdAt: '', approvedAt: null,
});

describe('isAdmin with several e-mails', () => {
  it('accepts every listed e-mail, ignoring spaces and case', () => {
    const list = ' A@x.sk ,b@Y.sk';
    expect(isAdmin(user('a@x.sk'), list)).toBe(true);
    expect(isAdmin(user('b@y.sk'), list)).toBe(true);
    expect(isAdmin(user('c@x.sk'), list)).toBe(false);
  });
  it('an empty list or empty entries make nobody admin', () => {
    expect(isAdmin(user(''), '')).toBe(false);
    expect(isAdmin(user('a@x.sk'), ' , ,')).toBe(false);
    expect(isAdmin(user(''), 'a@x.sk,,')).toBe(false);
  });
  it('a pending listed e-mail is not admin', () => {
    expect(isAdmin(user('a@x.sk', 'pending'), 'a@x.sk,b@x.sk')).toBe(false);
  });
});

async function setup() {
  const made = makeEnv();
  made.env.ADMIN_EMAIL = 'admin@example.com, admin2@example.com';
  const admin = await signIn(made.env, { email: 'admin@example.com' });
  return { ...made, admin, app: createApp() };
}

async function seed(env: { DB: D1Database }, kv: { put(k: string, v: ArrayBuffer): Promise<void> }, userId: string, tag: string) {
  const db = env.DB;
  const ids = { photo: `${tag}-photo`, s1: `${tag}-s1`, s2: `${tag}-s2` };
  for (const id of Object.values(ids)) await kv.put(`img:${userId}:${id}`, new ArrayBuffer(3));
  await db.batch([
    db.prepare("INSERT INTO categories (id, user_id, name, sort_order) VALUES (?, ?, 'K', 0)").bind(`${tag}-c`, userId),
    db
      .prepare(
        `INSERT INTO recipes (id, user_id, title, ingredient_groups, steps, photo, source_images, created_at, updated_at)
         VALUES (?, ?, 'R', '[]', '[]', ?, ?, 't', 't')`,
      )
      .bind(`${tag}-r`, userId, ids.photo, JSON.stringify([ids.s1, ids.s2])),
    db.prepare('INSERT INTO recipe_categories (recipe_id, category_id) VALUES (?, ?)').bind(`${tag}-r`, `${tag}-c`),
    db.prepare('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(`${tag}-t`, userId, 'x'),
    db.prepare("INSERT INTO extract_usage (user_id, day, count) VALUES (?, '2026-12-19', 1)").bind(userId),
  ]);
}

const tables = ['recipes', 'categories', 'recipe_categories', 'sessions', 'reset_tokens', 'extract_usage'];
async function counts(db: D1Database, userId: string, email: string) {
  const out: Record<string, number> = {};
  const q = {
    recipes: 'SELECT COUNT(*) AS n FROM recipes WHERE user_id = ?',
    categories: 'SELECT COUNT(*) AS n FROM categories WHERE user_id = ?',
    recipe_categories: 'SELECT COUNT(*) AS n FROM recipe_categories WHERE recipe_id IN (SELECT id FROM recipes WHERE user_id = ?)',
    sessions: 'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?',
    reset_tokens: 'SELECT COUNT(*) AS n FROM reset_tokens WHERE user_id = ?',
    extract_usage: 'SELECT COUNT(*) AS n FROM extract_usage WHERE user_id = ?',
  } as Record<string, string>;
  for (const t of tables) out[t] = (await db.prepare(q[t]).bind(userId).first<{ n: number }>())!.n;
  out.failed_logins = (await db.prepare('SELECT COUNT(*) AS n FROM failed_logins WHERE email = ?').bind(email).first<{ n: number }>())!.n;
  out.users = (await db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').bind(userId).first<{ n: number }>())!.n;
  return out;
}

describe('DELETE /api/admin/users/:id', () => {
  it('deletes everything of the target and nothing of another user', async () => {
    const { env, db, kv, admin, app } = await setup();
    const a = await signIn(env, { email: 'a@x.sk' });
    const b = await signIn(env, { email: 'b@x.sk' });
    await seed(env, kv, a.user.id, 'a');
    await seed(env, kv, b.user.id, 'b');
    await db.batch([
      db.prepare('INSERT INTO failed_logins (email, count, window_start) VALUES (?, 1, ?)').bind('a@x.sk', 't'),
      db.prepare('INSERT INTO failed_logins (email, count, window_start) VALUES (?, 1, ?)').bind('b@x.sk', 't'),
    ]);
    const before = await counts(db, b.user.id, 'b@x.sk');

    const r = await call(app, env, 'DELETE', `/api/admin/users/${a.user.id}`, { cookie: admin.cookie });
    expect(r.status).toBe(204);

    const gone = await counts(db, a.user.id, 'a@x.sk');
    expect(Object.values(gone).every((n) => n === 0)).toBe(true);
    expect(await counts(db, b.user.id, 'b@x.sk')).toEqual(before);
    expect(before.recipes).toBe(1);
    expect([...kv.store.keys()].filter((k) => k.startsWith(`img:${a.user.id}:`))).toEqual([]);
    expect([...kv.store.keys()].filter((k) => k.startsWith(`img:${b.user.id}:`))).toHaveLength(3);
  });

  it('refuses to delete yourself (400)', async () => {
    const { env, admin, app } = await setup();
    const r = await call(app, env, 'DELETE', `/api/admin/users/${admin.user.id}`, { cookie: admin.cookie });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'cannot_change_self' });
  });

  it('refuses to delete another admin (409)', async () => {
    const { env, db, admin, app } = await setup();
    const other = await signIn(env, { email: 'ADMIN2@example.com' });
    const r = await call(app, env, 'DELETE', `/api/admin/users/${other.user.id}`, { cookie: admin.cookie });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: 'cannot_change_admin' });
    expect(await findUserById(db, other.user.id)).not.toBeNull();
  });

  it('a listed admin cannot be blocked, rejected, reset or deleted, even when blocked or pending', async () => {
    const { env, db, admin, app } = await setup();
    for (const status of ['approved', 'blocked', 'pending'] as const) {
      const other = await signIn(env, { email: `admin2${status === 'approved' ? '' : status}@example.com`, status });
      env.ADMIN_EMAIL = 'admin@example.com, admin2@example.com, admin2blocked@example.com, admin2pending@example.com';
      for (const [method, path] of [
        ['POST', 'block'],
        ['POST', 'reject'],
        ['POST', 'reset-link'],
        ['DELETE', ''],
      ] as const) {
        const url = `/api/admin/users/${other.user.id}${path ? `/${path}` : ''}`;
        const r = await call(app, env, method, url, { cookie: admin.cookie });
        expect(r.status).toBe(409);
        expect(await r.json()).toEqual({ error: 'cannot_change_admin' });
      }
      const row = await findUserById(db, other.user.id);
      expect(row?.status).toBe(status);
    }
  });

  it('non-admin gets 403, unknown id 404, missing CSRF header is rejected', async () => {
    const { env, db, admin, app } = await setup();
    const a = await signIn(env);
    const b = await signIn(env);
    expect((await call(app, env, 'DELETE', `/api/admin/users/${b.user.id}`, { cookie: a.cookie })).status).toBe(403);
    expect(await findUserById(db, b.user.id)).not.toBeNull();
    const r = await call(app, env, 'DELETE', '/api/admin/users/nope', { cookie: admin.cookie });
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: 'not_found' });
    const noCsrf = await call(app, env, 'DELETE', `/api/admin/users/${b.user.id}`, { cookie: admin.cookie, csrf: false });
    expect(noCsrf.status).toBe(403);
    expect(await findUserById(db, b.user.id)).not.toBeNull();
  });

  it('still answers 204 and removes the rows when KV fails', async () => {
    const { env, db, kv, admin, app } = await setup();
    const a = await signIn(env, { email: 'a@x.sk' });
    await seed(env, kv, a.user.id, 'a');
    kv.delete = async () => {
      throw new Error('KV delete() limit exceeded for the day.');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await call(app, env, 'DELETE', `/api/admin/users/${a.user.id}`, { cookie: admin.cookie });
    expect(r.status).toBe(204);
    expect(await findUserById(db, a.user.id)).toBeNull();
    const gone = await counts(db, a.user.id, 'a@x.sk');
    expect(Object.values(gone).every((n) => n === 0)).toBe(true);
    expect(spy).toHaveBeenCalled();
    expect(JSON.stringify(spy.mock.calls)).not.toContain('limit exceeded');
    spy.mockRestore();
  });

  it('lists isAdmin per user', async () => {
    const { env, admin, app } = await setup();
    await signIn(env, { email: 'admin2@example.com' });
    await signIn(env, { email: 'z@x.sk' });
    const list = (await (await call(app, env, 'GET', '/api/admin/users', { cookie: admin.cookie })).json()) as {
      email: string;
      isAdmin: boolean;
    }[];
    expect(Object.fromEntries(list.map((u) => [u.email, u.isAdmin]))).toEqual({
      'admin@example.com': true,
      'admin2@example.com': true,
      'z@x.sk': false,
    });
  });
});
