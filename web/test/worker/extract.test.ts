import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/worker/app';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const url = '/api/extract';
const body = { kind: 'text', text: 'Palacinky: mlieko, vajcia, muka', categories: ['Dezerty'] };

afterEach(() => vi.restoreAllMocks());

describe('POST /api/extract', () => {
  it('forwards the body to EXTRACT with the bearer token and returns status and body unchanged', async () => {
    const { env, extract } = makeEnv();
    extract.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ recipe: { title: 'X' }, photoUrl: null }), { status: 200 }),
    );
    const app = createApp();
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(await r.json()).toEqual({ recipe: { title: 'X' }, photoUrl: null });
    expect(extract.fetch).toHaveBeenCalledTimes(1);
    const [target, init] = extract.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe('https://recepty-extract/extract');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer test-app-token',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual(body);
  });

  it('allows 20 calls per day, then 429 without calling EXTRACT; next day passes again', async () => {
    const { env, extract } = makeEnv();
    let now = new Date('2026-12-05T10:00:00Z');
    const app = createApp({ now: () => now });
    const u = await signIn(env);
    for (let i = 0; i < 20; i++) {
      const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
      expect(r.status).toBe(200);
    }
    const blocked = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: 'rate_limited' });
    expect(extract.fetch).toHaveBeenCalledTimes(20);

    now = new Date('2026-12-06T00:00:01Z');
    const next = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(next.status).toBe(200);
  });

  it('gives each user their own limit and honours USER_DAILY_EXTRACT_LIMIT', async () => {
    const { env } = makeEnv({ USER_DAILY_EXTRACT_LIMIT: '1' });
    const app = createApp();
    const a = await signIn(env);
    const b = await signIn(env);
    expect((await call(app, env, 'POST', url, { cookie: a.cookie, json: body })).status).toBe(200);
    expect((await call(app, env, 'POST', url, { cookie: a.cookie, json: body })).status).toBe(429);
    expect((await call(app, env, 'POST', url, { cookie: b.cookie, json: body })).status).toBe(200);
  });

  it('forwards upstream errors unchanged', async () => {
    const { env, extract } = makeEnv();
    extract.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'not_a_recipe' }), { status: 422 }),
    );
    const app = createApp();
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(422);
    expect(await r.json()).toEqual({ error: 'not_a_recipe' });
  });

  it('maps an upstream 401 unauthorized to 502 ai_failed (never leaks 401 to the client)', async () => {
    const { env, extract } = makeEnv();
    extract.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApp();
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'ai_failed' });
    expect(spy).toHaveBeenCalledWith('extract upstream returned unexpected status', 401);
  });

  it('maps a non-JSON upstream 500 to 502 ai_failed', async () => {
    const { env, extract } = makeEnv();
    extract.fetch.mockResolvedValueOnce(new Response('<html>oops</html>', { status: 500 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApp();
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'ai_failed' });
  });

  it('returns 502 ai_failed when EXTRACT.fetch throws', async () => {
    const { env, extract } = makeEnv();
    extract.fetch.mockRejectedValueOnce(new Error('boom'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApp();
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'ai_failed' });
    expect(spy).toHaveBeenCalled();
  });

  it('rejects invalid bodies with 400 and no EXTRACT call or quota use', async () => {
    const { env, extract } = makeEnv({ USER_DAILY_EXTRACT_LIMIT: '1' });
    const app = createApp();
    const u = await signIn(env);
    for (const json of [{ kind: 'nope' }, { kind: 'text', text: '', categories: [] }, null]) {
      const r = await call(app, env, 'POST', url, { cookie: u.cookie, json });
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: 'bad_request' });
    }
    const raw = await Promise.resolve(
      app.request(
        `http://localhost${url}`,
        {
          method: 'POST',
          headers: { 'X-Requested-With': 'recepty', Cookie: u.cookie, 'Content-Type': 'application/json' },
          body: '{not json',
        },
        env,
      ),
    );
    expect(raw.status).toBe(400);
    expect(extract.fetch).not.toHaveBeenCalled();
    expect((await call(app, env, 'POST', url, { cookie: u.cookie, json: body })).status).toBe(200);
  });

  it('forbids pending users and rejects anonymous callers', async () => {
    const { env, extract } = makeEnv();
    const app = createApp();
    const p = await signIn(env, { status: 'pending' });
    expect((await call(app, env, 'POST', url, { cookie: p.cookie, json: body })).status).toBe(403);
    expect((await call(app, env, 'POST', url, { json: body })).status).toBe(401);
    expect(extract.fetch).not.toHaveBeenCalled();
  });
});
