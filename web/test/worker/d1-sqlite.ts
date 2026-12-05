import Database from 'better-sqlite3';

type Bind = unknown;

class Stmt {
  constructor(
    private raw: Database.Database,
    readonly sql: string,
    private args: Bind[] = [],
  ) {}

  bind(...args: Bind[]) {
    return new Stmt(this.raw, this.sql, args.map((a) => (a === undefined ? null : a)));
  }

  async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
    const row = this.raw.prepare(this.sql).get(...(this.args as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (col ? row[col] : row) as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: true; meta: { changes: number } }> {
    const results = this.raw.prepare(this.sql).all(...(this.args as never[])) as T[];
    return { results, success: true, meta: { changes: 0 } };
  }

  async run(): Promise<{ success: true; meta: { changes: number } }> {
    const info = this.raw.prepare(this.sql).run(...(this.args as never[]));
    return { success: true, meta: { changes: info.changes } };
  }
}

/** Podmnožina D1Database, ktorú používajú repozitáre, nad better-sqlite3 v pamäti. */
export function createD1(): D1Database {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const db = {
    prepare: (sql: string) => new Stmt(raw, sql),
    async batch(stmts: Stmt[]) {
      raw.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
    exec(sql: string) {
      raw.exec(sql);
    },
  };
  return db as unknown as D1Database;
}
