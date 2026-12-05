export type Env = {
  DB: D1Database;
  IMAGES: KVNamespace;
  EXTRACT: Fetcher;
  ADMIN_EMAIL: string;
  USER_DAILY_EXTRACT_LIMIT: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  EXTRACT_APP_TOKEN: string;
};

export type AppDeps = {
  now: () => Date;
  fetch: typeof fetch;
};

// Ďalšie úlohy pridajú `user` a `sessionHash`.
export type AppEnv = {
  Bindings: Env;
  Variables: { deps: AppDeps };
};
