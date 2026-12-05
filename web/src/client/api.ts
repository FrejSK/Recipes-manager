import type { ApiErrorCode } from '../shared/api-types';

export class ApiError extends Error {
  status: number;
  code: ApiErrorCode | 'network';

  constructor(status: number, code: ApiErrorCode | 'network') {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Overridable in tests so a 401 does not navigate jsdom. */
export const redirects = {
  toLogin: (): void => window.location.assign('/prihlasenie'),
};

export type ApiInit = { method?: string; json?: unknown; form?: FormData };

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const headers: Record<string, string> = { 'X-Requested-With': 'recepty' };
  let body: BodyInit | undefined;
  if (init.form) {
    body = init.form;
  } else if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(path, { method: init.method ?? 'GET', headers, body, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'network');
  }

  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: ApiErrorCode } | null;
    // Only a missing/expired session redirects; invalid_credentials is also a 401.
    if (res.status === 401 && data?.error === 'unauthorized' && path !== '/api/me' && !path.startsWith('/api/auth/')) {
      redirects.toLogin();
    }
    throw new ApiError(res.status, data?.error ?? 'bad_request');
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
