import { DEFAULT_CATEGORIES } from '@recipes/core';
import { describe, expect, it } from 'vitest';

import { resolveGoogleLogin, type GoogleProfile } from '../../src/worker/google-login';
import { findUserByEmail, findUserById, isAdmin } from '../../src/worker/users-repo';
import { makeEnv } from './fakes';
import { signIn } from './helpers';

const ADMIN = 'admin@example.com';
const NOW = new Date('2026-12-05T10:00:00Z');

const profile = (over: Partial<GoogleProfile> = {}): GoogleProfile => ({
  sub: 'g-sub-1',
  email: 'jana@gmail.com',
  emailVerified: true,
  name: 'Jana Google',
  ...over,
});

async function sessionCount(db: D1Database, userId: string): Promise<number> {
  const r = await db
    .prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

async function categoryNames(db: D1Database, userId: string): Promise<string[]> {
  const r = await db
    .prepare('SELECT name FROM categories WHERE user_id = ? ORDER BY sort_order')
    .bind(userId)
    .all<{ name: string }>();
  return r.results.map((x) => x.name);
}

describe('resolveGoogleLogin', () => {
  it('creates a pending Google account for a new e-mail', async () => {
    const { db } = makeEnv();
    const u = await resolveGoogleLogin(db, profile(), ADMIN, NOW);
    expect(u).toMatchObject({
      email: 'jana@gmail.com',
      status: 'pending',
      googleSub: 'g-sub-1',
      passwordHash: null,
      name: 'Jana Google',
    });
    expect(await categoryNames(db, u.id)).toEqual([]);
  });

  it('links Google to an approved password account without touching password or status', async () => {
    const { env, db } = makeEnv();
    const { user } = await signIn(env, { email: 'jana@gmail.com', password: 'password1' });
    const u = await resolveGoogleLogin(db, profile(), ADMIN, NOW);
    expect(u.id).toBe(user.id);
    expect(u.passwordHash).toBe(user.passwordHash);
    expect(u.status).toBe('approved');
    expect(u.googleSub).toBe('g-sub-1');
  });

  it('keeps a blocked account blocked and links Google', async () => {
    const { env, db } = makeEnv();
    const { user } = await signIn(env, { email: 'jana@gmail.com', status: 'blocked', password: 'password1' });
    const u = await resolveGoogleLogin(db, profile(), ADMIN, NOW);
    expect(u.id).toBe(user.id);
    expect(u.status).toBe('blocked');
    expect(u.googleSub).toBe('g-sub-1');
    expect(u.passwordHash).toBe(user.passwordHash);
  });

  it('takes over a pending password account: password removed, sessions revoked', async () => {
    const { env, db } = makeEnv();
    const { user } = await signIn(env, { email: 'jana@gmail.com', status: 'pending', password: 'password1' });
    expect(await sessionCount(db, user.id)).toBe(1);
    const u = await resolveGoogleLogin(db, profile(), ADMIN, NOW);
    expect(u.id).toBe(user.id);
    expect(u.passwordHash).toBeNull();
    expect(u.status).toBe('pending');
    expect(u.name).toBe('Jana Google');
    expect(u.googleSub).toBe('g-sub-1');
    expect(await sessionCount(db, user.id)).toBe(0);
  });

  it('takes over a rejected account and makes it pending again', async () => {
    const { env, db } = makeEnv();
    const { user } = await signIn(env, { email: 'jana@gmail.com', status: 'rejected', password: 'password1' });
    const u = await resolveGoogleLogin(db, profile(), ADMIN, NOW);
    expect(u.id).toBe(user.id);
    expect(u.status).toBe('pending');
    expect(u.passwordHash).toBeNull();
    expect(await sessionCount(db, user.id)).toBe(0);
  });

  it('finds the account by sub even after the Google e-mail changed', async () => {
    const { db } = makeEnv();
    const first = await resolveGoogleLogin(db, profile(), ADMIN, NOW);
    const second = await resolveGoogleLogin(db, profile({ email: 'new@gmail.com' }), ADMIN, NOW);
    expect(second.id).toBe(first.id);
    expect(second.email).toBe('jana@gmail.com');
    expect(await findUserByEmail(db, 'new@gmail.com')).toBeNull();
  });

  it('approves the ADMIN_EMAIL account, seeds default categories and grants admin', async () => {
    const { db } = makeEnv();
    const u = await resolveGoogleLogin(db, profile({ sub: 'adm', email: ADMIN }), ADMIN, NOW);
    expect(u.status).toBe('approved');
    expect(u.approvedAt).toBe(NOW.toISOString());
    expect(isAdmin(u, ADMIN)).toBe(true);
    expect(await categoryNames(db, u.id)).toEqual([...DEFAULT_CATEGORIES]);
  });

  it('takes over a password-registered ADMIN_EMAIL squatter and approves the real admin', async () => {
    const { env, db } = makeEnv();
    const { user } = await signIn(env, { email: ADMIN, status: 'pending', password: 'attacker-pw1' });
    const u = await resolveGoogleLogin(db, profile({ sub: 'adm', email: 'Admin@Example.com' }), ADMIN, NOW);
    expect(u.id).toBe(user.id);
    expect(u.passwordHash).toBeNull();
    expect(u.status).toBe('approved');
    expect(isAdmin(u, ADMIN)).toBe(true);
    expect(await sessionCount(db, user.id)).toBe(0);
  });

  it('does not re-seed categories when an already-approved user passes through again', async () => {
    const { db } = makeEnv();
    const u = await resolveGoogleLogin(db, profile({ sub: 'adm', email: ADMIN }), ADMIN, NOW);
    await resolveGoogleLogin(db, profile({ sub: 'adm', email: ADMIN }), ADMIN, NOW);
    expect(await categoryNames(db, u.id)).toHaveLength(DEFAULT_CATEGORIES.length);
  });

  it('matches e-mail case-insensitively', async () => {
    const { env, db } = makeEnv();
    const { user } = await signIn(env, { email: 'jana@gmail.com', password: 'password1' });
    const u = await resolveGoogleLogin(db, profile({ email: 'Jana@Gmail.com' }), ADMIN, NOW);
    expect(u.id).toBe(user.id);
    const stored = await findUserById(db, user.id);
    expect(stored?.googleSub).toBe('g-sub-1');
  });

  it('rejects an unverified e-mail and writes nothing', async () => {
    const { env, db } = makeEnv();
    const { user } = await signIn(env, { email: 'jana@gmail.com', status: 'pending', password: 'password1' });
    await expect(
      resolveGoogleLogin(db, profile({ emailVerified: false }), ADMIN, NOW),
    ).rejects.toThrow('email_not_verified');
    const stored = await findUserById(db, user.id);
    expect(stored?.googleSub).toBeNull();
    expect(stored?.passwordHash).toBe(user.passwordHash);
    expect(await sessionCount(db, user.id)).toBe(1);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  for (const status of ['approved', 'pending'] as const) {
    it(`refuses to rebind a ${status} account linked to another sub`, async () => {
      const { env, db } = makeEnv();
      const { user } = await signIn(env, {
        email: 'jana@gmail.com',
        status,
        google: true,
        password: 'password1',
      });
      await expect(
        resolveGoogleLogin(db, profile({ sub: 'other-sub' }), ADMIN, NOW),
      ).rejects.toThrow('google_account_mismatch');
      expect(await findUserById(db, user.id)).toEqual(user);
      expect(await sessionCount(db, user.id)).toBe(1);
    });
  }
});

