import { describe, expect, it } from 'vitest';

import { clearLoginFailures, isLoginLocked, recordLoginFailure } from '../../src/worker/limits';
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
