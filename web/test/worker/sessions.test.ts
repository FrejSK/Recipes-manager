import { describe, expect, it } from 'vitest';

import { createSession, deleteUserSessions, getSession } from '../../src/worker/sessions';
import { insertUser, isAdmin, toMe, type UserRow } from '../../src/worker/users-repo';
import { makeEnv } from './fakes';

const T0 = new Date('2026-01-01T00:00:00.000Z');
const hours = (d: Date, h: number) => new Date(d.getTime() + h * 3600_000);

async function mkUser(db: D1Database, over: Partial<UserRow> = {}) {
  return insertUser(db, {
    email: ' Jano@Example.com ',
    name: 'Jano',
    passwordHash: null,
    googleSub: null,
    status: 'approved',
    createdAt: T0.toISOString(),
    ...over,
  });
}

describe('sessions', () => {
  it('createSession + getSession vráti používateľa; surový token nie je v D1', async () => {
    const { db } = makeEnv();
    const user = await mkUser(db);
    expect(user.email).toBe('jano@example.com');
    const token = await createSession(db, user.id, T0);
    const s = await getSession(db, token, hours(T0, 1));
    expect(s?.user.id).toBe(user.id);
    const row = await db.prepare('SELECT token_hash FROM sessions').first<{ token_hash: string }>();
    expect(row?.token_hash).not.toBe(token);
    expect(s?.tokenHash).toBe(row?.token_hash);
  });

  it('neznámy token → null', async () => {
    const { db } = makeEnv();
    expect(await getSession(db, 'nope', T0)).toBeNull();
  });

  it('po 30 dňoch bez použitia → null a riadok je zmazaný', async () => {
    const { db } = makeEnv();
    const user = await mkUser(db);
    const token = await createSession(db, user.id, T0);
    expect(await getSession(db, token, hours(T0, 30 * 24))).toBeNull();
    const n = await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it('po 25 h sa predĺži (renewed), po ďalšej hodine už nie', async () => {
    const { db } = makeEnv();
    const user = await mkUser(db);
    const token = await createSession(db, user.id, T0);
    const before = await db.prepare('SELECT expires_at FROM sessions').first<{ expires_at: string }>();
    const first = await getSession(db, token, hours(T0, 25));
    expect(first?.renewed).toBe(true);
    const after = await db.prepare('SELECT expires_at FROM sessions').first<{ expires_at: string }>();
    expect(after!.expires_at > before!.expires_at).toBe(true);
    expect(after!.expires_at).toBe(hours(T0, 25 + 30 * 24).toISOString());
    const second = await getSession(db, token, hours(T0, 26));
    expect(second?.renewed).toBe(false);
  });

  it('deleteUserSessions zruší všetky sessions používateľa', async () => {
    const { db } = makeEnv();
    const user = await mkUser(db);
    const a = await createSession(db, user.id, T0);
    const b = await createSession(db, user.id, T0);
    await deleteUserSessions(db, user.id);
    expect(await getSession(db, a, T0)).toBeNull();
    expect(await getSession(db, b, T0)).toBeNull();
  });
});

describe('isAdmin / toMe', () => {
  const base: UserRow = {
    id: '1',
    email: 'admin@example.com',
    name: 'A',
    passwordHash: null,
    googleSub: 'sub',
    status: 'approved',
    createdAt: '',
    approvedAt: null,
  };

  it('e-mail sedí + Google → true', () => {
    expect(isAdmin(base, 'admin@example.com')).toBe(true);
  });
  it('e-mail sedí bez Google → false', () => {
    expect(isAdmin({ ...base, googleSub: null }, 'admin@example.com')).toBe(false);
  });
  it('iný e-mail → false', () => {
    expect(isAdmin({ ...base, email: 'x@example.com' }, 'admin@example.com')).toBe(false);
  });
  it('prázdny adminEmail → false', () => {
    expect(isAdmin({ ...base, email: '' }, '')).toBe(false);
  });
  it('toMe vráti pendingCount iba adminovi', () => {
    expect(toMe(base, 'admin@example.com', 3)).toMatchObject({
      isAdmin: true, pendingCount: 3, hasPassword: false, hasGoogle: true,
    });
    expect(toMe({ ...base, email: 'x@example.com', passwordHash: 'h' }, 'admin@example.com', 3)).toMatchObject({
      isAdmin: false, pendingCount: 0, hasPassword: true,
    });
  });
});
