import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { createApp } from '../../src/worker/app';
import { makeEnv } from './fakes';
import { call, signIn } from './helpers';

const NOW = new Date('2026-12-05T10:00:00Z');
const nowSec = Math.floor(NOW.getTime() / 1000);

function b64url(s: string): string {
  return Buffer.from(s).toString('base64url');
}

function idToken(claims: Record<string, unknown>): string {
  return `${b64url('{"alg":"none"}')}.${b64url(JSON.stringify(claims))}.sig`;
}

const goodClaims = {
  iss: 'https://accounts.google.com',
  aud: 'test-client-id',
  exp: nowSec + 3600,
  sub: 'g-sub-1',
  email: 'jana@gmail.com',
  email_verified: true,
  name: 'Jana',
};

function setup(claims: Record<string, unknown> | null = goodClaims, tokenStatus = 200) {
  const fetchMock: Mock = vi.fn(async () =>
    Response.json(claims ? { id_token: idToken(claims) } : {}, { status: tokenStatus }),
  );
  const app = createApp({ now: () => NOW, fetch: fetchMock as unknown as typeof fetch });
  return { app, fetchMock, ...makeEnv() };
}

async function start(app: ReturnType<typeof createApp>, env: ReturnType<typeof makeEnv>['env']) {
  const res = await call(app, env, 'GET', '/api/auth/google');
  const sc = res.headers.get('Set-Cookie') ?? '';
  const value = sc.split(';')[0].slice('g_oauth='.length);
  return { res, sc, value, state: value.split('.')[0], verifier: value.split('.')[1] };
}

const callbackPath = (state: string) => `/api/auth/google/callback?code=abc&state=${state}`;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('GET /api/auth/google', () => {
  it('redirects to Google with PKCE and sets the g_oauth cookie', async () => {
    const { app, env } = setup();
    const { res, sc, state, verifier } = await start(app, env);
    expect(res.status).toBe(302);
    const loc = res.headers.get('Location') ?? '';
    expect(loc.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')).toBe(true);
    expect(loc).toContain('code_challenge_method=S256');
    expect(loc).toContain('redirect_uri=http%3A%2F%2Flocalhost%2Fapi%2Fauth%2Fgoogle%2Fcallback');
    expect(loc).toContain('client_id=test-client-id');
    expect(loc).toContain('response_type=code');
    expect(loc).toContain('prompt=select_account');
    expect(loc).toContain(`state=${state}`);
    const challenge = Buffer.from(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
    ).toString('base64url');
    expect(loc).toContain(`code_challenge=${challenge}`);
    expect(sc).toContain('HttpOnly');
    expect(sc).toContain('Secure');
    expect(sc).toContain('SameSite=Lax');
    expect(sc).toContain('Path=/api/auth/google');
    expect(sc).toContain('Max-Age=600');
  });
});

describe('GET /api/auth/google/callback', () => {
  it('signs in with a matching state, sends the verifier and clears g_oauth', async () => {
    const { app, env, fetchMock } = setup();
    const { value, state, verifier } = await start(app, env);
    const res = await call(app, env, 'GET', callbackPath(state), { cookie: `g_oauth=${value}` });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/');
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith('sid=') && c.includes('HttpOnly'))).toBe(true);
    expect(cookies.some((c) => c.startsWith('g_oauth=;') && c.includes('Max-Age=0'))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(init.body as string);
    expect(form.get('code_verifier')).toBe(verifier);
    expect(form.get('code')).toBe('abc');
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('client_secret')).toBe('test-client-secret');
    const sid = cookies.find((c) => c.startsWith('sid='))!.split(';')[0];
    const me = await call(app, env, 'GET', '/api/me', { cookie: sid });
    expect(await me.json()).toMatchObject({ email: 'jana@gmail.com', status: 'pending', hasGoogle: true });
  });

  it('rejects a different state without calling the token endpoint', async () => {
    const { app, env, fetchMock } = setup();
    const { value } = await start(app, env);
    const res = await call(app, env, 'GET', callbackPath('other'), { cookie: `g_oauth=${value}` });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/prihlasenie?chyba=google');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.headers.getSetCookie().some((c) => c.startsWith('sid='))).toBe(false);
  });

  it('rejects a missing g_oauth cookie without calling the token endpoint', async () => {
    const { app, env, fetchMock } = setup();
    const res = await call(app, env, 'GET', callbackPath('anything'));
    expect(res.headers.get('Location')).toBe('/prihlasenie?chyba=google');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  async function failsWith(claims: Record<string, unknown> | null, status = 200) {
    const { app, env } = setup(claims, status);
    const { value, state } = await start(app, env);
    const res = await call(app, env, 'GET', callbackPath(state), { cookie: `g_oauth=${value}` });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/prihlasenie?chyba=google');
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith('sid='))).toBe(false);
    expect(cookies.some((c) => c.startsWith('g_oauth=;'))).toBe(true);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(n?.n).toBe(0);
  }

  it('rejects a wrong audience', () => failsWith({ ...goodClaims, aud: 'someone-else' }));
  it('rejects an expired id_token', () => failsWith({ ...goodClaims, exp: nowSec - 10 }));
  it('rejects a wrong issuer', () => failsWith({ ...goodClaims, iss: 'https://evil.example' }));
  it('rejects an unverified e-mail', () => failsWith({ ...goodClaims, email_verified: false }));
  it('rejects a missing id_token', () => failsWith(null));
  it('rejects a failing token endpoint', () => failsWith(goodClaims, 400));

  it('accepts email_verified as the string "true" and the bare issuer', async () => {
    const { app, env } = setup({ ...goodClaims, iss: 'accounts.google.com', email_verified: 'true' });
    const { value, state } = await start(app, env);
    const res = await call(app, env, 'GET', callbackPath(state), { cookie: `g_oauth=${value}` });
    expect(res.headers.get('Location')).toBe('/');
  });

  it('redirects to the error page on a malformed id_token', async () => {
    const fetchMock = vi.fn(async () => Response.json({ id_token: 'garbage' }));
    const app = createApp({ now: () => NOW, fetch: fetchMock as unknown as typeof fetch });
    const { env } = makeEnv();
    const { value, state } = await start(app, env);
    const res = await call(app, env, 'GET', callbackPath(state), { cookie: `g_oauth=${value}` });
    expect(res.headers.get('Location')).toBe('/prihlasenie?chyba=google');
  });

  it('redirects to the error page when another Google identity claims a linked e-mail', async () => {
    const { app, env } = setup();
    const { user } = await signIn(env, { email: 'jana@gmail.com', google: true });
    const { value, state } = await start(app, env);
    const res = await call(app, env, 'GET', callbackPath(state), { cookie: `g_oauth=${value}` });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/prihlasenie?chyba=google');
    expect(res.headers.getSetCookie().some((c) => c.startsWith('sid='))).toBe(false);
    const row = await env.DB.prepare('SELECT google_sub FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ google_sub: string }>();
    expect(row?.google_sub).toBe(user.googleSub);
  });
});
