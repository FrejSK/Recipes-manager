import { vi } from 'vitest';

import type { Me } from '../../src/shared/api-types';

export const baseMe: Me = {
  id: 'u1',
  email: 'a@b.sk',
  name: 'Anna',
  status: 'approved',
  isAdmin: false,
  hasPassword: true,
  hasGoogle: false,
  pendingCount: 0,
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>;

/** Mocks fetch by "METHOD /path"; unknown routes return 404. */
export function mockFetch(routes: Record<string, Handler>): void {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const key = `${init?.method ?? 'GET'} ${url}`;
    const handler = routes[key];
    return handler ? handler(init) : jsonResponse({ error: 'not_found' }, 404);
  });
}
