import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/worker/app';
import { call } from './helpers';
import { makeEnv } from './fakes';

describe('app', () => {
  it('GET /api/health → 200 {ok:true}', async () => {
    const { env } = makeEnv();
    const res = await call(createApp(), env, 'GET', '/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('neznáma /api cesta → 404 {error:"not_found"}', async () => {
    const { env } = makeEnv();
    const res = await call(createApp(), env, 'GET', '/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('POST bez X-Requested-With → 403 {error:"forbidden"}', async () => {
    const { env } = makeEnv();
    const res = await call(createApp(), env, 'POST', '/api/health', { csrf: false });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
  });

  it('POST s X-Requested-With prejde csrf', async () => {
    const { env } = makeEnv();
    const res = await call(createApp(), env, 'POST', '/api/nope');
    expect(res.status).toBe(404);
  });

  it('migrácia vytvorí všetky tabuľky', async () => {
    const { db } = makeEnv();
    const { results } = await db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all<{ name: string }>();
    expect(results.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        'users', 'sessions', 'reset_tokens', 'failed_logins', 'extract_usage',
        'categories', 'recipes', 'recipe_categories',
      ]),
    );
  });

  it('db.batch je atómový a foreign keys sú zapnuté', async () => {
    const { db } = makeEnv();
    await expect(
      db.batch([
        db.prepare("INSERT INTO users (id,email,name,status,created_at) VALUES ('u','a@b.c','A','pending','t')"),
        db.prepare("INSERT INTO sessions (token_hash,user_id,expires_at,renewed_at) VALUES ('h','missing','t','t')"),
      ]),
    ).rejects.toThrow();
    const n = await db.prepare('SELECT COUNT(*) AS n FROM users').first<number>('n');
    expect(n).toBe(0);
  });
});
