import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/worker/app';
import type { Env } from '../../src/worker/env';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const url = '/api/categories';

type Cat = { id: string; name: string; sortOrder: number };

async function create(
  app: ReturnType<typeof createApp>,
  env: Env,
  cookie: string,
  name: string,
): Promise<{ status: number; body: Cat }> {
  const r = await call(app, env, 'POST', url, { cookie, json: { name } });
  return { status: r.status, body: (await r.json()) as Cat };
}

describe('categories', () => {
  it('creates categories at the end and lists them in order', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const a = await create(app, env, u.cookie, '  Polievky ');
    const b = await create(app, env, u.cookie, 'Dezerty');
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ name: 'Polievky', sortOrder: 0 });
    expect(b.body.sortOrder).toBe(1);
    const list = await call(app, env, 'GET', url, { cookie: u.cookie });
    expect(await list.json()).toEqual([a.body, b.body]);
  });

  it('rejects empty and too long names', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    for (const name of ['', '   ', 'x'.repeat(51)]) {
      const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: { name } });
      expect(r.status).toBe(400);
    }
    const created = await create(app, env, u.cookie, 'Ok');
    const r = await call(app, env, 'PUT', `${url}/${created.body.id}`, {
      cookie: u.cookie,
      json: { name: ' ' },
    });
    expect(r.status).toBe(400);
  });

  it('renames a category', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const a = await create(app, env, u.cookie, 'Starý');
    const r = await call(app, env, 'PUT', `${url}/${a.body.id}`, {
      cookie: u.cookie,
      json: { name: 'Nový' },
    });
    expect(r.status).toBe(204);
    const list = await call(app, env, 'GET', url, { cookie: u.cookie });
    expect(await list.json()).toEqual([{ ...a.body, name: 'Nový' }]);
  });

  it('deleting a category keeps the recipe and removes only the link', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const a = await create(app, env, u.cookie, 'Polievky');
    await env.DB.prepare(
      `INSERT INTO recipes (id, user_id, title, ingredient_groups, steps, source_images, created_at, updated_at)
       VALUES ('r1', ?, 'Gulášovka', '[]', '[]', '[]', 'now', 'now')`,
    )
      .bind(u.user.id)
      .run();
    await env.DB.prepare('INSERT INTO recipe_categories (recipe_id, category_id) VALUES (?, ?)')
      .bind('r1', a.body.id)
      .run();
    const r = await call(app, env, 'DELETE', `${url}/${a.body.id}`, { cookie: u.cookie });
    expect(r.status).toBe(204);
    const recipes = await env.DB.prepare('SELECT COUNT(*) AS n FROM recipes').first<{ n: number }>();
    const links = await env.DB.prepare('SELECT COUNT(*) AS n FROM recipe_categories').first<{
      n: number;
    }>();
    expect(recipes?.n).toBe(1);
    expect(links?.n).toBe(0);
  });

  it('isolates users: B cannot see, rename or delete the category of A', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const a = await signIn(env);
    const b = await signIn(env);
    const cat = await create(app, env, a.cookie, 'Moje');
    const list = await call(app, env, 'GET', url, { cookie: b.cookie });
    expect(await list.json()).toEqual([]);
    const put = await call(app, env, 'PUT', `${url}/${cat.body.id}`, {
      cookie: b.cookie,
      json: { name: 'Hacked' },
    });
    expect(put.status).toBe(404);
    const del = await call(app, env, 'DELETE', `${url}/${cat.body.id}`, { cookie: b.cookie });
    expect(del.status).toBe(404);
    const missing = await call(app, env, 'DELETE', `${url}/nope`, { cookie: a.cookie });
    expect(missing.status).toBe(404);
    const still = await call(app, env, 'GET', url, { cookie: a.cookie });
    expect(await still.json()).toEqual([cat.body]);
  });

  it('forbids pending users', async () => {
    const { env } = makeEnv();
    const u = await signIn(env, { status: 'pending' });
    const r = await call(createApp(), env, 'GET', url, { cookie: u.cookie });
    expect(r.status).toBe(403);
  });
});
