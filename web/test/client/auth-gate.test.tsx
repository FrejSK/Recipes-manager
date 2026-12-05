import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/client/App';
import { api, redirects } from '../../src/client/api';
import { AuthProvider } from '../../src/client/auth';
import { baseMe, jsonResponse, mockFetch } from './helpers';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

it('shows the pending status page with a logout button', async () => {
  mockFetch({ 'GET /api/me': () => jsonResponse({ ...baseMe, status: 'pending' }) });
  renderAt('/');
  expect(await screen.findByText('Čakáš na schválenie. Daj vedieť správcovi.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Odhlásiť' })).toBeInTheDocument();
});

it('refreshes /api/me from the pending page so an approved user gets in', async () => {
  let approved = false;
  let meCalls = 0;
  mockFetch({
    'GET /api/me': () => {
      meCalls++;
      return jsonResponse(approved ? baseMe : { ...baseMe, status: 'pending' });
    },
    'GET /api/recipes': () => jsonResponse([]),
    'GET /api/categories': () => jsonResponse([]),
  });
  renderAt('/');
  await screen.findByText('Čakáš na schválenie. Daj vedieť správcovi.');
  const before = meCalls;
  approved = true;
  await userEvent.click(screen.getByRole('button', { name: 'Obnoviť' }));
  expect(await screen.findByText('Zatiaľ tu nie sú žiadne recepty.')).toBeInTheDocument();
  expect(meCalls).toBe(before + 1);
});

it.each(['rejected', 'blocked'])('shows the denied text for %s', async (status) => {
  mockFetch({ 'GET /api/me': () => jsonResponse({ ...baseMe, status }) });
  renderAt('/');
  expect(await screen.findByText('Prístup bol zamietnutý.')).toBeInTheDocument();
});

it('redirects to the login page without a session', async () => {
  mockFetch({ 'GET /api/me': () => jsonResponse({ error: 'unauthorized' }, 401) });
  renderAt('/kategorie');
  expect(await screen.findByRole('button', { name: 'Prihlásiť sa' })).toBeInTheDocument();
});

it('shows the users link with the pending count to admins only', async () => {
  mockFetch({ 'GET /api/me': () => jsonResponse({ ...baseMe, isAdmin: true, pendingCount: 2 }) });
  const { unmount } = renderAt('/');
  expect(await screen.findByRole('link', { name: 'Používatelia (2)' })).toBeInTheDocument();
  unmount();

  mockFetch({ 'GET /api/me': () => jsonResponse(baseMe) });
  renderAt('/');
  expect(await screen.findByRole('link', { name: 'Kategórie' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Používatelia/ })).not.toBeInTheDocument();
});

it('redirects non-admins away from /pouzivatelia', async () => {
  mockFetch({ 'GET /api/me': () => jsonResponse(baseMe) });
  renderAt('/pouzivatelia');
  expect(await screen.findByRole('heading', { name: 'Recepty' })).toBeInTheDocument();
});

it('logout posts and returns to the login page', async () => {
  let loggedOut = false;
  mockFetch({
    'GET /api/me': () =>
      loggedOut ? jsonResponse({ error: 'unauthorized' }, 401) : jsonResponse({ ...baseMe, status: 'pending' }),
    'POST /api/auth/logout': () => {
      loggedOut = true;
      return new Response(null, { status: 204 });
    },
  });
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: 'Odhlásiť' }));
  expect(await screen.findByRole('button', { name: 'Prihlásiť sa' })).toBeInTheDocument();
});

it('api() redirects to login on 401 except for /api/me and /api/auth/*', async () => {
  const spy = vi.spyOn(redirects, 'toLogin').mockImplementation(() => {});
  mockFetch({
    'GET /api/recipes': () => jsonResponse({ error: 'unauthorized' }, 401),
    'GET /api/me': () => jsonResponse({ error: 'unauthorized' }, 401),
    'POST /api/auth/login': () => jsonResponse({ error: 'unauthorized' }, 401),
  });
  await expect(api('/api/recipes')).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
  expect(spy).toHaveBeenCalledTimes(1);
  await expect(api('/api/me')).rejects.toMatchObject({ status: 401 });
  await expect(api('/api/auth/login', { method: 'POST', json: {} })).rejects.toMatchObject({ status: 401 });
  expect(spy).toHaveBeenCalledTimes(1);
});

it('api() throws ApiError with code network when fetch fails', async () => {
  mockFetch({
    'GET /api/x': () => {
      throw new TypeError('failed');
    },
  });
  await expect(api('/api/x')).rejects.toMatchObject({ status: 0, code: 'network' });
});
