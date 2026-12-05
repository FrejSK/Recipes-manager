import Database from 'better-sqlite3';

type Bind = unknown;
type D1Result<T> = { results: T[]; success: true; meta: { changes: number; last_row_id: number } };

class Stmt {
  constructor(
    private raw: Database.Database,
    readonly sql: string,
    private args: Bind[] = [],
  ) {}

  bind(...args: Bind[]) {
    return new Stmt(this.raw, this.sql, args.map((a) => (a === undefined ? null : a)));
  }

  /** Synchrónne vykonanie; SELECT vráti riadky, zápis meta.changes (ako D1). */
  execSync<T = Record<string, unknown>>(): D1Result<T> {
    const st = this.raw.prepare(this.sql);
    const args = this.args as never[];
    if (st.reader) {
      return { results: st.all(...args) as T[], success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    const info = st.run(...args);
    return {
      results: [],
      success: true,
      meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) },
    };
  }

  async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
    const row = this.raw.prepare(this.sql).get(...(this.args as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (col ? row[col] : row) as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.execSync<T>();
  }

  async run(): Promise<D1Result<never>> {
    return this.execSync<never>();
  }
}

/** Podmnožina D1Database, ktorú používajú repozitáre, nad better-sqlite3 v pamäti. */
export function createD1(): D1Database {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const db = {
    prepare: (sql: string) => new Stmt(raw, sql),
    // Žiadne await medzi BEGIN a COMMIT, takže súbežné požiadavky sa neprekladajú.
    async batch(stmts: Stmt[]) {
      return raw.transaction(() => stmts.map((s) => s.execSync()))();
    },
    exec(sql: string) {
      raw.exec(sql);
    },
  };
  return db as unknown as D1Database;
}
