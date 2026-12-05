import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi, type Mock } from 'vitest';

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
  extract: { fetch: Mock };
} {
  const db = createD1();
  for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) {
    (db as unknown as { exec: (s: string) => void }).exec(readFileSync(join(migrationsDir, f), 'utf8'));
  }
  const kv = new FakeKV();
  const extract = { fetch: vi.fn(async () => new Response('{}', { status: 200 })) };
  const env = {
    DB: db,
    IMAGES: kv as unknown as KVNamespace,
    EXTRACT: extract as unknown as Fetcher,
    ADMIN_EMAIL: 'admin@example.com',
    USER_DAILY_EXTRACT_LIMIT: '20',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    EXTRACT_APP_TOKEN: 'test-app-token',
    ...overrides,
  } as Env;
  return { env, db: env.DB, kv, extract };
}
