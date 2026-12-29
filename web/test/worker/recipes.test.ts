import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/worker/app';
import type { Env } from '../../src/worker/env';
import { downloadRemoteImage, MAX_IMAGE_BYTES } from '../../src/worker/images';
import { FakeKV, makeEnv } from './fakes';
import { call, signIn } from './helpers';

type RecipeOut = {
  id: string;
  title: string;
  photo: string | null;
  sourceImages: string[];
  categoryIds: string[];
  createdAt: string;
  updatedAt: string;
};

const base = {
  title: 'Guláš',
  servings: 4,
  prepMinutes: null,
  cookMinutes: null,
  totalMinutes: null,
  ingredientGroups: [],
  steps: ['Uvar'],
  categoryIds: [] as string[],
  notes: null,
  photo: null,
  sourceImages: [],
  sourceUrl: null,
  sourceText: null,
};

const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill);
const file = (data: Uint8Array, type = 'image/jpeg') => new File([data as BlobPart], 'x', { type });

function form(recipe: unknown, files: Record<string, File> = {}): FormData {
  const f = new FormData();
  f.set('recipe', typeof recipe === 'string' ? recipe : JSON.stringify(recipe));
  for (const [k, v] of Object.entries(files)) f.set(k, v);
  return f;
}

async function save(
  app: ReturnType<typeof createApp>,
  env: Env,
  cookie: string,
  recipe: unknown,
  files: Record<string, File> = {},
  method = 'POST',
  path = '/api/recipes',
): Promise<Response> {
  return call(app, env, method, path, { cookie, form: form(recipe, files) });
}

function imageKeys(kv: FakeKV): string[] {
  return [...kv.store.keys()].filter((k) => k.startsWith('img:'));
}

describe('recipes API', () => {
  it('stores, changes and clears what a portion is; rejects unknown kinds', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const res = await save(app, env, u.cookie, { ...base, servingsUnit: 'tray' });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const read = async () =>
      ((await (await call(app, env, 'GET', `/api/recipes/${id}`, { cookie: u.cookie })).json()) as { servingsUnit: unknown }).servingsUnit;
    expect(await read()).toBe('tray');
    await save(app, env, u.cookie, { ...base, servingsUnit: 'cup' }, {}, 'PUT', `/api/recipes/${id}`);
    expect(await read()).toBe('cup');
    // A client that does not know the field yet.
    expect((await save(app, env, u.cookie, base, {}, 'PUT', `/api/recipes/${id}`)).status).toBe(200);
    expect(await read()).toBeNull();
    expect((await save(app, env, u.cookie, { ...base, servingsUnit: 'bucket' })).status).toBe(400);
  });

  it('stores a photo and two screenshots and serves identical bytes', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const res = await save(
      app,
      env,
      u.cookie,
      {
        ...base,
        photo: { kind: 'upload', field: 'p' },
        sourceImages: [
          { kind: 'upload', field: 's1' },
          { kind: 'upload', field: 's2' },
        ],
      },
      { p: file(bytes(10, 1), 'image/png'), s1: file(bytes(20, 2)), s2: file(bytes(30, 3), 'image/webp') },
    );
    expect(res.status).toBe(201);
    const r = (await res.json()) as RecipeOut;
    expect(r.photo).toBeTruthy();
    expect(r.sourceImages).toHaveLength(2);
    expect(r.createdAt).toBe(r.updatedAt);
    expect(imageKeys(kv)).toHaveLength(3);

    const img = await call(app, env, 'GET', `/api/images/${r.photo}`, { cookie: u.cookie });
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(img.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(bytes(10, 1));
    const shot = await call(app, env, 'GET', `/api/images/${r.sourceImages[1]}`, { cookie: u.cookie });
    expect(shot.headers.get('content-type')).toBe('image/webp');
    expect(new Uint8Array(await shot.arrayBuffer())).toEqual(bytes(30, 3));
  });

  it('isolates users: list, detail, image', async () => {
    const { env, db } = makeEnv();
    const app = createApp();
    const a = await signIn(env);
    const b = await signIn(env);
    const ra = (await (
      await save(app, env, a.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5)) })
    ).json()) as RecipeOut;
    await save(app, env, b.cookie, { ...base, title: 'Cudzie' });

    const listB = (await (await call(app, env, 'GET', '/api/recipes', { cookie: b.cookie })).json()) as RecipeOut[];
    expect(listB.map((r) => r.title)).toEqual(['Cudzie']);
    expect((await call(app, env, 'GET', `/api/recipes/${ra.id}`, { cookie: b.cookie })).status).toBe(404);
    expect((await call(app, env, 'GET', `/api/images/${ra.photo}`, { cookie: b.cookie })).status).toBe(404);
    expect((await call(app, env, 'GET', `/api/images/${ra.photo}`, { cookie: a.cookie })).status).toBe(200);
    expect((await call(app, env, 'PUT', `/api/recipes/${ra.id}`, { cookie: b.cookie, form: form(base) })).status).toBe(404);
    expect((await call(app, env, 'DELETE', `/api/recipes/${ra.id}`, { cookie: b.cookie })).status).toBe(404);
    const row = await db.prepare('SELECT COUNT(*) AS n FROM recipes').first<{ n: number }>();
    expect(row?.n).toBe(2);
  });

  it('lists newest first', async () => {
    const { env } = makeEnv();
    let t = Date.parse('2026-01-01T00:00:00Z');
    const app = createApp({ now: () => new Date((t += 1000)) });
    const u = await signIn(env);
    await save(app, env, u.cookie, { ...base, title: 'Prvý' });
    await save(app, env, u.cookie, { ...base, title: 'Druhý' });
    const list = (await (await call(app, env, 'GET', '/api/recipes', { cookie: u.cookie })).json()) as RecipeOut[];
    expect(list.map((r) => r.title)).toEqual(['Druhý', 'Prvý']);
  });

  it('rejects a stored image of another user and writes nothing', async () => {
    const { env, kv, db } = makeEnv();
    const app = createApp();
    const a = await signIn(env);
    const b = await signIn(env);
    const ra = (await (
      await save(app, env, a.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5)) })
    ).json()) as RecipeOut;
    const puts = kv.putCount;

    const res = await save(
      app,
      env,
      b.cookie,
      { ...base, photo: { kind: 'stored', id: ra.photo }, sourceImages: [{ kind: 'upload', field: 's' }] },
      { s: file(bytes(5)) },
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('bad_request');
    expect(kv.putCount).toBe(puts);
    const n = await db.prepare('SELECT COUNT(*) AS n FROM recipes WHERE user_id = ?').bind(b.user.id).first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it('PUT removes dropped images from KV and keeps unchanged stored ones', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const r = (await (
      await save(
        app,
        env,
        u.cookie,
        {
          ...base,
          photo: { kind: 'upload', field: 'p' },
          sourceImages: [{ kind: 'upload', field: 's' }],
        },
        { p: file(bytes(5, 1)), s: file(bytes(5, 2)) },
      )
    ).json()) as RecipeOut;
    expect(imageKeys(kv)).toHaveLength(2);

    const res = await save(
      app,
      env,
      u.cookie,
      { ...base, title: 'Nový', photo: null, sourceImages: [{ kind: 'stored', id: r.sourceImages[0] }] },
      {},
      'PUT',
      `/api/recipes/${r.id}`,
    );
    expect(res.status).toBe(200);
    const out = (await res.json()) as RecipeOut;
    expect(out).toMatchObject({ id: r.id, title: 'Nový', photo: null, sourceImages: r.sourceImages, createdAt: r.createdAt });
    expect(imageKeys(kv)).toEqual([`img:${u.user.id}:${r.sourceImages[0]}`]);
    const get = (await (await call(app, env, 'GET', `/api/recipes/${r.id}`, { cookie: u.cookie })).json()) as RecipeOut;
    expect(get.title).toBe('Nový');
  });

  it('PUT keeps createdAt and bumps updatedAt', async () => {
    const { env } = makeEnv();
    let t = Date.parse('2026-01-01T00:00:00Z');
    const app = createApp({ now: () => new Date((t += 60_000)) });
    const u = await signIn(env);
    const r = (await (await save(app, env, u.cookie, base)).json()) as RecipeOut;
    const out = (await (await save(app, env, u.cookie, base, {}, 'PUT', `/api/recipes/${r.id}`)).json()) as RecipeOut;
    expect(out.createdAt).toBe(r.createdAt);
    expect(out.updatedAt > r.updatedAt).toBe(true);
  });

  it('DELETE removes the recipe and all its images', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const r = (await (
      await save(
        app,
        env,
        u.cookie,
        { ...base, photo: { kind: 'upload', field: 'p' }, sourceImages: [{ kind: 'upload', field: 's' }] },
        { p: file(bytes(5)), s: file(bytes(5)) },
      )
    ).json()) as RecipeOut;
    const res = await call(app, env, 'DELETE', `/api/recipes/${r.id}`, { cookie: u.cookie });
    expect(res.status).toBe(204);
    expect(imageKeys(kv)).toHaveLength(0);
    expect((await call(app, env, 'GET', `/api/recipes/${r.id}`, { cookie: u.cookie })).status).toBe(404);
  });

  it('rolls back KV writes when D1 fails', async () => {
    const { env, kv, db } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    await db.prepare('DROP TABLE recipe_categories').run();
    await db.prepare('DROP TABLE recipes').run();
    const quiet = console.error;
    console.error = () => undefined;
    try {
      const res = await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5)) });
      expect(res.status).toBe(500);
    } finally {
      console.error = quiet;
    }
    expect(imageKeys(kv)).toHaveLength(0);
    expect(kv.putCount).toBe(1);
    expect(kv.deleteCount).toBe(1);
  });

  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const ascii = (s: string) => [...s].map((ch) => ch.charCodeAt(0));
  const WEBP_BYTES = new Uint8Array([...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP'), 5]);
  const GIF_BYTES = new Uint8Array([...ascii('GIF89a'), 1, 2, 3]);
  const AVIF_BYTES = new Uint8Array([0, 0, 0, 0x1c, ...ascii('ftypavif'), 0, 0, 0, 0]);
  const reply = (body: Uint8Array | string, type: string | null) =>
    new Response(body as BodyInit, { status: 200, headers: type === null ? {} : { 'content-type': type } });

  describe('downloadRemoteImage content and headers', () => {
    const run = async (body: Uint8Array | string, type: string | null) =>
      downloadRemoteImage((async () => reply(body, type)) as unknown as typeof fetch, 'https://img.example/a');
    const capture = (out: { h?: Headers }) =>
      (async (_u: string, init: RequestInit) => {
        out.h = new Headers(init.headers);
        return reply(PNG_BYTES, 'image/png');
      }) as unknown as typeof fetch;

    it('sends browser-like headers and the referer', async () => {
      const out: { h?: Headers } = {};
      await downloadRemoteImage(capture(out), 'https://img.example/a.png', 1000, 'https://recipes.example/r/1');
      expect(out.h!.get('user-agent')).toMatch(/Mozilla\/5\.0.*Chrome/);
      expect(out.h!.get('accept')).toBe('image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5');
      expect(out.h!.get('referer')).toBe('https://recipes.example/r/1');
    });

    it('omits the referer when there is no source url', async () => {
      const out: { h?: Headers } = {};
      await downloadRemoteImage(capture(out), 'https://img.example/a.png');
      expect(out.h!.has('referer')).toBe(false);
    });

    it('accepts an octet-stream JPEG as image/jpeg', async () => {
      expect((await run(JPEG_BYTES, 'application/octet-stream'))?.contentType).toBe('image/jpeg');
      expect((await run(JPEG_BYTES, null))?.contentType).toBe('image/jpeg');
    });
    it('uses the sniffed type over the header', async () => {
      expect((await run(PNG_BYTES, 'image/jpg'))?.contentType).toBe('image/png');
      expect((await run(WEBP_BYTES, 'image/png'))?.contentType).toBe('image/webp');
    });
    it('rejects an HTML body served as an image', async () => {
      expect(await run('<html>blocked</html>', 'image/jpeg')).toBeNull();
    });
    it('accepts GIF and AVIF', async () => {
      expect((await run(GIF_BYTES, 'image/gif'))?.contentType).toBe('image/gif');
      expect((await run(AVIF_BYTES, 'image/avif'))?.contentType).toBe('image/avif');
    });
  });

  it('passes the recipe sourceUrl as referer when downloading the photo', async () => {
    let referer: string | null = null;
    const f = (async (_u: string, init: RequestInit) => {
      referer = new Headers(init.headers).get('referer');
      return reply(PNG_BYTES, 'image/png');
    }) as unknown as typeof fetch;
    const { env } = makeEnv();
    const app = createApp({ fetch: f });
    const u = await signIn(env);
    await save(app, env, u.cookie, {
      ...base,
      sourceUrl: 'https://recipes.example/r/1',
      photo: { kind: 'remote', url: 'https://img.example/a.png' },
    });
    expect(referer).toBe('https://recipes.example/r/1');
  });

  describe('remote photo', () => {
    const png = (init: ResponseInit & { body?: BodyInit } = {}) =>
      new Response((init.body ?? PNG_BYTES) as BodyInit, {
        status: 200,
        headers: { 'content-type': 'image/png' },
        ...init,
      });

    async function withRemote(fetchImpl: typeof fetch) {
      const { env, kv } = makeEnv();
      const app = createApp({ fetch: fetchImpl });
      const u = await signIn(env);
      const res = await save(app, env, u.cookie, { ...base, photo: { kind: 'remote', url: 'https://img.example/a.png' } });
      return { res, kv, out: (await res.clone().json()) as RecipeOut };
    }

    it('stores a downloaded image', async () => {
      const { res, kv, out } = await withRemote((async () => png()) as unknown as typeof fetch);
      expect(res.status).toBe(201);
      expect(out.photo).toBeTruthy();
      expect(imageKeys(kv)).toHaveLength(1);
    });

    it.each([
      ['404', () => png({ status: 404 })],
      ['an HTML body', () => png({ body: '<html>blocked</html>' })],
      ['6 MB body', () => png({ body: bytes(MAX_IMAGE_BYTES + 1) })],
      ['6 MB content-length', () => png({ headers: { 'content-type': 'image/png', 'content-length': '6000000' } })],
    ])('saves the recipe without a photo for %s', async (_n, make) => {
      const { res, kv, out } = await withRemote((async () => make()) as unknown as typeof fetch);
      expect(res.status).toBe(201);
      expect(out.photo).toBeNull();
      expect(imageKeys(kv)).toHaveLength(0);
    });

    it('saves without a photo when the download fails or times out', async () => {
      const { res, out } = await withRemote((async () => {
        throw new Error('boom');
      }) as unknown as typeof fetch);
      expect(res.status).toBe(201);
      expect(out.photo).toBeNull();
    });

    it('aborts after the timeout', async () => {
      const hang = ((_u: string, init: RequestInit) =>
        new Promise((_res, rej) => {
          init.signal!.addEventListener('abort', () => rej(new Error('aborted')));
        })) as unknown as typeof fetch;
      expect(await downloadRemoteImage(hang, 'https://img.example/a.png', 20)).toBeNull();
    });

    it('refuses non-http urls', async () => {
      let called = false;
      const f = (async () => {
        called = true;
        return png();
      }) as unknown as typeof fetch;
      expect(await downloadRemoteImage(f, 'file:///etc/passwd')).toBeNull();
      expect(await downloadRemoteImage(f, 'not a url')).toBeNull();
      expect(called).toBe(false);
    });
  });

  it('rejects a 6 MB upload with image_too_large', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const res = await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(6 * 1024 * 1024)) });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('image_too_large');
    expect(kv.putCount).toBe(0);
  });

  it('rejects unsupported types and missing upload fields', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const gif = await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5), 'image/gif') });
    expect(gif.status).toBe(400);
    expect(((await gif.json()) as { error: string }).error).toBe('bad_request');
    const missing = await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'nope' } });
    expect(missing.status).toBe(400);
  });

  it('rejects more than 21 images', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const files: Record<string, File> = {};
    const sourceImages = Array.from({ length: 21 }, (_v, i) => {
      files[`s${i}`] = file(bytes(3));
      return { kind: 'upload', field: `s${i}` };
    });
    const res = await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'p' }, sourceImages }, { p: file(bytes(3)), ...files });
    expect(res.status).toBe(400);
    expect(kv.putCount).toBe(0);
  });

  it('validates the recipe field', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    expect((await save(app, env, u.cookie, { ...base, title: '   ' })).status).toBe(400);
    expect((await save(app, env, u.cookie, '{nope')).status).toBe(400);
    expect((await save(app, env, u.cookie, { ...base, servings: -1 })).status).toBe(400);
    expect((await save(app, env, u.cookie, { ...base, sourceUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await call(app, env, 'POST', '/api/recipes', { cookie: u.cookie, form: new FormData() })).status).toBe(400);
  });

  it('drops foreign categories, keeps order and removes duplicates', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const a = await signIn(env);
    const b = await signIn(env);
    const mk = async (cookie: string, name: string) =>
      ((await (await call(app, env, 'POST', '/api/categories', { cookie, json: { name } })).json()) as { id: string }).id;
    const a1 = await mk(a.cookie, 'A1');
    const a2 = await mk(a.cookie, 'A2');
    const foreign = await mk(b.cookie, 'B1');
    const res = await save(app, env, a.cookie, { ...base, categoryIds: [a2, foreign, a1, a2] });
    const out = (await res.json()) as RecipeOut;
    expect(out.categoryIds).toEqual([a2, a1]);
    const get = (await (await call(app, env, 'GET', `/api/recipes/${out.id}`, { cookie: a.cookie })).json()) as RecipeOut;
    expect([...get.categoryIds].sort()).toEqual([a1, a2].sort());
  });

  it('rejects stored images on POST, even the own ones (shared images would vanish with another recipe)', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const r1 = (await (
      await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5)) })
    ).json()) as RecipeOut;
    const puts = kv.putCount;
    const res = await save(app, env, u.cookie, { ...base, title: 'R2', photo: { kind: 'stored', id: r1.photo } });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('bad_request');
    expect(kv.putCount).toBe(puts);
    expect(((await (await call(app, env, 'GET', '/api/recipes', { cookie: u.cookie })).json()) as RecipeOut[])).toHaveLength(1);
  });

  it('PUT accepts only stored ids from the recipe itself', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const r1 = (await (
      await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5)) })
    ).json()) as RecipeOut;
    const r2 = (await (await save(app, env, u.cookie, { ...base, title: 'R2' })).json()) as RecipeOut;
    const puts = kv.putCount;
    const res = await save(
      app,
      env,
      u.cookie,
      { ...base, title: 'Zmena', photo: { kind: 'stored', id: r1.photo }, sourceImages: [{ kind: 'upload', field: 's' }] },
      { s: file(bytes(5)) },
      'PUT',
      `/api/recipes/${r2.id}`,
    );
    expect(res.status).toBe(400);
    expect(kv.putCount).toBe(puts);
    const unchanged = (await (await call(app, env, 'GET', `/api/recipes/${r2.id}`, { cookie: u.cookie })).json()) as RecipeOut;
    expect(unchanged.title).toBe('R2');
  });

  it('rejects 51 categoryIds before any KV write', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const ids = Array.from({ length: 51 }, (_v, i) => `c${i}`);
    const res = await save(app, env, u.cookie, { ...base, categoryIds: ids, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5)) });
    expect(res.status).toBe(400);
    expect(kv.putCount).toBe(0);
  });

  it('rejects oversized ingredient lists and remote urls', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const item = { amount: null, amountMax: null, unit: null, name: 'x', note: null };
    const tooManyGroups = Array.from({ length: 51 }, () => ({ name: null, items: [] }));
    const tooManyItems = [{ name: null, items: Array.from({ length: 201 }, () => item) }];
    const longName = [{ name: null, items: [{ ...item, name: 'x'.repeat(501) }] }];
    for (const ingredientGroups of [tooManyGroups, tooManyItems, longName]) {
      expect((await save(app, env, u.cookie, { ...base, ingredientGroups })).status).toBe(400);
    }
    const url = `https://e.example/${'a'.repeat(2100)}`;
    expect((await save(app, env, u.cookie, { ...base, photo: { kind: 'remote', url } })).status).toBe(400);
    expect((await save(app, env, u.cookie, { ...base, ingredientGroups: [{ name: 'G', items: [item] }] })).status).toBe(201);
  });

  it('a failing KV delete after commit does not fail PUT or DELETE', async () => {
    const { env, kv } = makeEnv();
    const app = createApp();
    const u = await signIn(env);
    const r = (await (
      await save(app, env, u.cookie, { ...base, photo: { kind: 'upload', field: 'p' } }, { p: file(bytes(5)) })
    ).json()) as RecipeOut;
    kv.delete = async () => {
      throw new Error('kv down');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const put = await save(app, env, u.cookie, { ...base, title: 'Nový' }, {}, 'PUT', `/api/recipes/${r.id}`);
      expect(put.status).toBe(200);
      expect(((await put.json()) as RecipeOut).photo).toBeNull();
      const del = await call(app, env, 'DELETE', `/api/recipes/${r.id}`, { cookie: u.cookie });
      expect(del.status).toBe(204);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    expect((await call(app, env, 'GET', `/api/recipes/${r.id}`, { cookie: u.cookie })).status).toBe(404);
  });

  it('requires an approved user', async () => {
    const { env } = makeEnv();
    const app = createApp();
    const u = await signIn(env, { status: 'pending' });
    expect((await call(app, env, 'GET', '/api/recipes', { cookie: u.cookie })).status).toBe(403);
    expect((await call(app, env, 'GET', '/api/images/x', {})).status).toBe(401);
  });
});
