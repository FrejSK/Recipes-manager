import { describe, expect, it } from 'vitest';

import { clearLoginFailures, isLoginLocked, recordLoginFailure, takeExtractQuota } from '../../src/worker/limits';
import { makeEnv } from './fakes';

const t0 = new Date('2026-01-01T10:00:00Z');
const minutes = (n: number) => new Date(t0.getTime() + n * 60_000);

describe('login limits', () => {
  it('locks after 10 failures within the window', async () => {
    const { db: DB } = makeEnv();
    for (let i = 0; i < 9; i++) await recordLoginFailure(DB, 'a@x.sk', t0);
    expect(await isLoginLocked(DB, 'a@x.sk', t0)).toBe(false);
    await recordLoginFailure(DB, 'a@x.sk', t0);
    expect(await isLoginLocked(DB, 'a@x.sk', minutes(14))).toBe(true);
    expect(await isLoginLocked(DB, 'a@x.sk', minutes(15))).toBe(false);
  });

  it('normalizes the e-mail and is per e-mail', async () => {
    const { db: DB } = makeEnv();
    for (let i = 0; i < 10; i++) await recordLoginFailure(DB, ' A@X.sk ', t0);
    expect(await isLoginLocked(DB, 'a@x.sk', t0)).toBe(true);
    expect(await isLoginLocked(DB, 'b@x.sk', t0)).toBe(false);
  });

  it('starts a new window after expiry', async () => {
    const { db: DB } = makeEnv();
    for (let i = 0; i < 10; i++) await recordLoginFailure(DB, 'a@x.sk', t0);
    await recordLoginFailure(DB, 'a@x.sk', minutes(20));
    expect(await isLoginLocked(DB, 'a@x.sk', minutes(20))).toBe(false);
    const row = await DB.prepare('SELECT count, window_start FROM failed_logins').first<{
      count: number;
      window_start: string;
    }>();
    expect(row).toEqual({ count: 1, window_start: minutes(20).toISOString() });
  });

  it('clearLoginFailures resets', async () => {
    const { db: DB } = makeEnv();
    for (let i = 0; i < 10; i++) await recordLoginFailure(DB, 'a@x.sk', t0);
    await clearLoginFailures(DB, 'a@x.sk');
    expect(await isLoginLocked(DB, 'a@x.sk', t0)).toBe(false);
  });
});

describe('takeExtractQuota', () => {
  const day = new Date('2026-12-05T10:00:00Z');
  const counts = async (DB: D1Database) =>
    (await DB.prepare('SELECT user_id, count FROM extract_usage ORDER BY user_id').all()).results;

  it('stops a user at their own limit', async () => {
    const { db: DB } = makeEnv();
    expect(await takeExtractQuota(DB, 'u1', 2, 100, day)).toBe(true);
    expect(await takeExtractQuota(DB, 'u1', 2, 100, day)).toBe(true);
    expect(await takeExtractQuota(DB, 'u1', 2, 100, day)).toBe(false);
    expect(await takeExtractQuota(DB, 'u2', 2, 100, day)).toBe(true);
  });

  it('stops everyone at the day total without changing counters', async () => {
    const { db: DB } = makeEnv();
    expect(await takeExtractQuota(DB, 'u1', 10, 3, day)).toBe(true);
    expect(await takeExtractQuota(DB, 'u2', 10, 3, day)).toBe(true);
    expect(await takeExtractQuota(DB, 'u1', 10, 3, day)).toBe(true);
    const before = await counts(DB);
    expect(await takeExtractQuota(DB, 'u1', 10, 3, day)).toBe(false);
    expect(await takeExtractQuota(DB, 'u2', 10, 3, day)).toBe(false);
    expect(await takeExtractQuota(DB, 'u3', 10, 3, day)).toBe(false);
    expect(await counts(DB)).toEqual(before);
  });

  it('starts counting again on a new UTC day', async () => {
    const { db: DB } = makeEnv();
    expect(await takeExtractQuota(DB, 'u1', 1, 1, day)).toBe(true);
    expect(await takeExtractQuota(DB, 'u1', 1, 1, day)).toBe(false);
    expect(await takeExtractQuota(DB, 'u1', 1, 1, new Date('2026-12-06T00:00:01Z'))).toBe(true);
  });

  it('refuses when either limit is 0 or negative', async () => {
    const { db: DB } = makeEnv();
    expect(await takeExtractQuota(DB, 'u1', 0, 100, day)).toBe(false);
    expect(await takeExtractQuota(DB, 'u1', 5, 0, day)).toBe(false);
    expect(await takeExtractQuota(DB, 'u1', -1, 100, day)).toBe(false);
    expect(await counts(DB)).toEqual([]);
  });
});
