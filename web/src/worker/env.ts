import type { ExtractRequest } from '@recipes/core';

import type { ExtractResult } from './extract/extract';
import type { UserRow } from './users-repo';

export type Env = {
  DB: D1Database;
  IMAGES: KVNamespace;
  ADMIN_EMAIL: string;
  USER_DAILY_EXTRACT_LIMIT: string;
  TOTAL_DAILY_EXTRACT_LIMIT: string;
  GEMINI_API_KEY: string;
  GEMINI_MODEL: string;
  /** Unset → default fallback model, "" → no fallback. */
  GEMINI_FALLBACK_MODEL?: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
};

export type AppDeps = {
  now: () => Date;
  fetch: typeof fetch;
  makeExtractor: (env: Env) => (req: ExtractRequest) => Promise<ExtractResult>;
};

export type AppEnv = {
  Bindings: Env;
  Variables: { deps: AppDeps; user: UserRow; sessionHash: string };
};
