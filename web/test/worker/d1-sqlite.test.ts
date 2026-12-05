import { describe, expect, it } from 'vitest';

import { makeEnv } from './fakes';

const ins = (db: D1Database, id: string) =>
  db.prepare('INSERT INTO users (id,email,name,status,created_at) VALUES (?,?,?,?,?)').bind(id, `${id}@x.sk`, id, 'pending', 't');

describe('D1 adapter', () => {
  it('batch vráti výsledok pre každý príkaz vrátane SELECT results a meta.changes', async () => {
    const { db } = makeEnv();
    const out = await db.batch([ins(db, 'a'), db.prepare('SELECT id FROM users')]);
    expect(out[0].meta.changes).toBe(1);
    expect(out[1].results).toEqual([{ id: 'a' }]);
  });

  it('all() na zápise nehádže a hlási changes', async () => {
    const { db } = makeEnv();
    const r = await ins(db, 'a').all();
    expect(r.results).toEqual([]);
    expect(r.meta.changes).toBe(1);
  });

  it('súbežné batch-e sa neprekladajú', async () => {
    const { db } = makeEnv();
    await Promise.all([db.batch([ins(db, 'a'), ins(db, 'b')]), db.batch([ins(db, 'c'), ins(db, 'd')])]);
    const n = await db.prepare('SELECT COUNT(*) AS n FROM users').first<number>('n');
    expect(n).toBe(4);
  });

  it('first(col) vráti stĺpec a undefined sa bindne ako NULL', async () => {
    const { db } = makeEnv();
    await db
      .prepare('INSERT INTO users (id,email,name,password_hash,status,created_at) VALUES (?,?,?,?,?,?)')
      .bind('a', 'a@x.sk', 'A', undefined, 'pending', 't')
      .run();
    expect(await db.prepare('SELECT name FROM users').first<string>('name')).toBe('A');
    expect(await db.prepare('SELECT password_hash FROM users').first('password_hash')).toBeNull();
    expect(await db.prepare('SELECT * FROM users WHERE id = ?').bind('zz').first()).toBeNull();
  });
});
