import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../../src/worker/env';
import { createD1 } from './d1-sqlite';

export class FakeKV {
  store = new Map<string, { value: ArrayBuffer; metadata?: unknown }>();
  putCount = 0;
  deleteCount = 0;

  async put(key: string, value: ArrayBuffer | string, opts?: { metadata?: unknown }) {
    this.putCount++;
    const buf = typeof value === 'string' ? new TextEncoder().encode(value).buffer : value;
    this.store.set(key, { value: buf as ArrayBuffer, metadata: opts?.metadata });
  }

  async get(key: string, type?: 'arrayBuffer' | 'text') {
    const e = this.store.get(key);
    if (!e) return null;
    return type === 'text' ? new TextDecoder().decode(e.value) : e.value;
  }

  async getWithMetadata(key: string, type?: 'arrayBuffer' | 'text') {
    const e = this.store.get(key);
    if (!e) return { value: null, metadata: null };
    const value = type === 'text' ? new TextDecoder().decode(e.value) : e.value;
    return { value, metadata: e.metadata ?? null };
  }

  async delete(key: string) {
    this.deleteCount++;
    this.store.delete(key);
  }

  async list(opts?: { prefix?: string }) {
    const keys = [...this.store.keys()]
      .filter((k) => !opts?.prefix || k.startsWith(opts.prefix))
      .map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

const migrationsDir = join(__dirname, '..', '..', 'migrations');

export function makeEnv(overrides: Partial<Env> = {}): {
  env: Env;
  db: D1Database;
  kv: FakeKV;
} {
  const db = createD1();
  for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) {
    (db as unknown as { exec: (s: string) => void }).exec(readFileSync(join(migrationsDir, f), 'utf8'));
  }
  const kv = new FakeKV();
  const env = {
    DB: db,
    IMAGES: kv as unknown as KVNamespace,
    ADMIN_EMAIL: 'admin@example.com',
    USER_DAILY_EXTRACT_LIMIT: '20',
    TOTAL_DAILY_EXTRACT_LIMIT: '100',
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_MODEL: 'test-model',
    GEMINI_FALLBACK_MODEL: '',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    ...overrides,
  } as Env;
  return { env, db: env.DB, kv };
}
