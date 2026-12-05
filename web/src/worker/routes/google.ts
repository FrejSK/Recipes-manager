import type { Context, Hono } from 'hono';

import type { AppEnv } from '../env';
import { randomToken } from '../crypto';
import { resolveGoogleLogin } from '../google-login';
import { createSession, sessionCookie } from '../sessions';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const COOKIE = 'g_oauth';
const COOKIE_PATH = '/api/auth/google';
const ERROR_URL = '/prihlasenie?chyba=google';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).split('+').join('-').split('/').join('_').split('=').join('');
}

function decodePayload(idToken: string): Record<string, unknown> {
  const part = idToken.split('.')[1];
  if (!part) throw new Error('malformed id_token');
  const b64 = part.split('-').join('+').split('_').join('/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (typeof parsed !== 'object' || parsed === null) throw new Error('malformed id_token');
  return parsed as Record<string, unknown>;
}

function readCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

const oauthCookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=${maxAge}`;

// Details are logged, never sent to the client.
function failure(c: Context<AppEnv>, err: unknown) {
  console.error('google login failed:', err);
  c.header('Set-Cookie', oauthCookie('', 0), { append: true });
  return c.redirect(ERROR_URL, 302);
}

export function registerGoogleRoutes(app: Hono<AppEnv>): void {
  app.get('/api/auth/google', async (c) => {
    const state = randomToken();
    const verifier = randomToken();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const url = new URL(AUTH_URL);
    url.searchParams.set('client_id', c.env.GOOGLE_CLIENT_ID);
    url.searchParams.set('redirect_uri', `${new URL(c.req.url).origin}/api/auth/google/callback`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', b64url(new Uint8Array(digest)));
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('prompt', 'select_account');
    c.header('Set-Cookie', oauthCookie(`${state}.${verifier}`, 600), { append: true });
    return c.redirect(url.toString(), 302);
  });

  app.get('/api/auth/google/callback', async (c) => {
    try {
      const cookie = readCookie(c.req.header('Cookie'), COOKIE);
      const [cookieState, verifier] = (cookie ?? '').split('.');
      const state = c.req.query('state');
      const code = c.req.query('code');
      if (!cookieState || !verifier || !state || state !== cookieState || !code) {
        throw new Error('state mismatch or missing code');
      }
      const deps = c.get('deps');
      const res = await deps.fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: c.env.GOOGLE_CLIENT_ID,
          client_secret: c.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: `${new URL(c.req.url).origin}/api/auth/google/callback`,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        }).toString(),
      });
      if (!res.ok) throw new Error(`token endpoint status ${res.status}`);
      const body = (await res.json()) as { id_token?: unknown };
      if (typeof body.id_token !== 'string') throw new Error('missing id_token');
      // Signature is not verified: the token came straight from Google over TLS.
      const claims = decodePayload(body.id_token);
      const now = deps.now();
      if (typeof claims.iss !== 'string' || !ISSUERS.includes(claims.iss)) throw new Error('bad iss');
      if (claims.aud !== c.env.GOOGLE_CLIENT_ID) throw new Error('bad aud');
      if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now.getTime()) {
        throw new Error('expired id_token');
      }
      if (typeof claims.sub !== 'string' || claims.sub === '') throw new Error('missing sub');
      if (typeof claims.email !== 'string' || claims.email === '') throw new Error('missing email');
      const email = claims.email;
      const user = await resolveGoogleLogin(
        c.env.DB,
        {
          sub: claims.sub,
          email,
          emailVerified: claims.email_verified === true || claims.email_verified === 'true',
          name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : email,
        },
        c.env.ADMIN_EMAIL,
        now,
      );
      const token = await createSession(c.env.DB, user.id, now);
      c.header('Set-Cookie', oauthCookie('', 0), { append: true });
      c.header('Set-Cookie', sessionCookie(token, now), { append: true });
      return c.redirect('/', 302);
    } catch (err) {
      return failure(c, err);
    }
  });
}
