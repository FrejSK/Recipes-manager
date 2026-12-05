import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/worker/app';
import type { ExtractResult } from '../../src/worker/extract/extract';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const url = '/api/extract';
const body = { kind: 'text', text: 'Palacinky: mlieko, vajcia, muka', categories: ['Dezerty'] };
const okResult = {
  ok: true,
  data: { recipe: { title: 'X' }, photoUrl: null },
} as unknown as ExtractResult;

function setup(result: ExtractResult | Error = okResult, overrides = {}) {
  const extractor = vi.fn(async (_req: unknown) => {
    if (result instanceof Error) throw result;
    return result;
  });
  const makeExtractor = vi.fn(() => extractor);
  const e = makeEnv(overrides);
  return { ...e, extractor, makeExtractor };
}

afterEach(() => vi.restoreAllMocks());

describe('POST /api/extract', () => {
  it('runs the extractor with the parsed body and returns its data', async () => {
    const { env, extractor, makeExtractor } = setup();
    const app = createApp({ makeExtractor });
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ recipe: { title: 'X' }, photoUrl: null });
    expect(makeExtractor).toHaveBeenCalledWith(env);
    expect(extractor).toHaveBeenCalledTimes(1);
    expect(extractor.mock.calls[0]![0]).toEqual(body);
  });

  it('maps extractor error codes to their status', async () => {
    const { env, makeExtractor } = setup({ ok: false, error: 'not_a_recipe' });
    const app = createApp({ makeExtractor });
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(422);
    expect(await r.json()).toEqual({ error: 'not_a_recipe' });
  });

  it('returns 502 ai_failed when the extractor throws', async () => {
    const { env, makeExtractor } = setup(new Error('boom'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApp({ makeExtractor });
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'ai_failed' });
    expect(spy).toHaveBeenCalledWith('extract_failed', { error: 'Error' });
  });

  it('allows 20 calls per day, then 429 without calling the extractor; next day passes again', async () => {
    const { env, extractor, makeExtractor } = setup(okResult, { TOTAL_DAILY_EXTRACT_LIMIT: '1000' });
    let now = new Date('2026-12-05T10:00:00Z');
    const app = createApp({ now: () => now, makeExtractor });
    const u = await signIn(env);
    for (let i = 0; i < 20; i++) {
      expect((await call(app, env, 'POST', url, { cookie: u.cookie, json: body })).status).toBe(200);
    }
    const blocked = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: 'rate_limited' });
    expect(extractor).toHaveBeenCalledTimes(20);

    now = new Date('2026-12-06T00:00:01Z');
    expect((await call(app, env, 'POST', url, { cookie: u.cookie, json: body })).status).toBe(200);
  });

  it('gives each user their own limit and honours USER_DAILY_EXTRACT_LIMIT', async () => {
    const { env, makeExtractor } = setup(okResult, { USER_DAILY_EXTRACT_LIMIT: '1' });
    const app = createApp({ makeExtractor });
    const a = await signIn(env);
    const b = await signIn(env);
    expect((await call(app, env, 'POST', url, { cookie: a.cookie, json: body })).status).toBe(200);
    expect((await call(app, env, 'POST', url, { cookie: a.cookie, json: body })).status).toBe(429);
    expect((await call(app, env, 'POST', url, { cookie: b.cookie, json: body })).status).toBe(200);
  });

  it('stops everyone once TOTAL_DAILY_EXTRACT_LIMIT is used up, without calling the extractor', async () => {
    const { env, extractor, makeExtractor } = setup(okResult, { TOTAL_DAILY_EXTRACT_LIMIT: '3' });
    const app = createApp({ makeExtractor });
    const a = await signIn(env);
    const b = await signIn(env);
    expect((await call(app, env, 'POST', url, { cookie: a.cookie, json: body })).status).toBe(200);
    expect((await call(app, env, 'POST', url, { cookie: b.cookie, json: body })).status).toBe(200);
    expect((await call(app, env, 'POST', url, { cookie: a.cookie, json: body })).status).toBe(200);
    for (const u of [a, b]) {
      const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
      expect(r.status).toBe(429);
      expect(await r.json()).toEqual({ error: 'rate_limited' });
    }
    expect(extractor).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid bodies with 400 and no extractor call or quota use', async () => {
    const { env, extractor, makeExtractor } = setup(okResult, { USER_DAILY_EXTRACT_LIMIT: '1' });
    const app = createApp({ makeExtractor });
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
    expect(extractor).not.toHaveBeenCalled();
    expect((await call(app, env, 'POST', url, { cookie: u.cookie, json: body })).status).toBe(200);
  });

  it('forbids pending users and rejects anonymous callers', async () => {
    const { env, extractor, makeExtractor } = setup();
    const app = createApp({ makeExtractor });
    const p = await signIn(env, { status: 'pending' });
    expect((await call(app, env, 'POST', url, { cookie: p.cookie, json: body })).status).toBe(403);
    expect((await call(app, env, 'POST', url, { json: body })).status).toBe(401);
    expect(extractor).not.toHaveBeenCalled();
  });

  it('returns 502 ai_failed without any network call when GEMINI_API_KEY is missing', async () => {
    const { env } = makeEnv({ GEMINI_API_KEY: '' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const app = createApp();
    const u = await signIn(env);
    const r = await call(app, env, 'POST', url, { cookie: u.cookie, json: body });
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'ai_failed' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
