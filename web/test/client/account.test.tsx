import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/client/App';
import { redirects } from '../../src/client/api';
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

const unauthorized = () => jsonResponse({ error: 'unauthorized' }, 401);

afterEach(() => {
  vi.restoreAllMocks();
});

it('Google-only user sees "Nastaviť heslo" without the current password field', async () => {
  mockFetch({ 'GET /api/me': () => jsonResponse({ ...baseMe, hasPassword: false, hasGoogle: true }) });
  renderAt('/ucet');
  expect(await screen.findByRole('button', { name: 'Nastaviť heslo' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Aktuálne heslo')).toBeNull();
  expect(screen.getByText('Prihlásený cez Google')).toBeInTheDocument();
  expect(screen.getByText('a@b.sk')).toBeInTheDocument();
});

it('changes the password with the current one and refreshes me', async () => {
  let body: unknown;
  let meCalls = 0;
  mockFetch({
    'GET /api/me': () => {
      meCalls++;
      return jsonResponse(baseMe);
    },
    'POST /api/account/password': (init) => {
      body = JSON.parse(init!.body as string);
      return new Response(null, { status: 204 });
    },
  });
  const user = userEvent.setup();
  renderAt('/ucet');
  await user.type(await screen.findByLabelText('Aktuálne heslo'), 'stare-heslo');
  await user.type(screen.getByLabelText('Nové heslo'), 'nove-heslo-1');
  await user.click(screen.getByRole('button', { name: 'Zmeniť heslo' }));
  expect(await screen.findByText('Heslo bolo zmenené.')).toBeInTheDocument();
  expect(body).toEqual({ currentPassword: 'stare-heslo', newPassword: 'nove-heslo-1' });
  expect(meCalls).toBe(2);
});

it('maps API error codes to Slovak messages', async () => {
  const toLogin = vi.spyOn(redirects, 'toLogin').mockImplementation(() => {});
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'POST /api/account/password': () => jsonResponse({ error: 'invalid_credentials' }, 401),
  });
  const user = userEvent.setup();
  renderAt('/ucet');
  await user.type(await screen.findByLabelText('Aktuálne heslo'), 'zle');
  await user.type(screen.getByLabelText('Nové heslo'), 'nove-heslo-1');
  await user.click(screen.getByRole('button', { name: 'Zmeniť heslo' }));
  expect(await screen.findByText('Aktuálne heslo nie je správne.')).toBeInTheDocument();
  expect(toLogin).not.toHaveBeenCalled();
});

it('logout button signs out', async () => {
  const logout = vi.fn(() => new Response(null, { status: 204 }));
  mockFetch({ 'GET /api/me': () => jsonResponse(baseMe), 'POST /api/auth/logout': logout });
  const user = userEvent.setup();
  renderAt('/ucet');
  await user.click(await screen.findByRole('button', { name: 'Odhlásiť' }));
  expect(logout).toHaveBeenCalled();
});

it('reset page: mismatching passwords send nothing and show an error', async () => {
  const reset = vi.fn(() => jsonResponse(baseMe));
  mockFetch({ 'GET /api/me': unauthorized, 'POST /api/auth/reset': reset });
  const user = userEvent.setup();
  renderAt('/nove-heslo/tok123');
  await user.type(await screen.findByLabelText('Nové heslo'), 'heslo-jedna');
  await user.type(screen.getByLabelText('Zopakuj heslo'), 'heslo-dva');
  await user.click(screen.getByRole('button', { name: 'Nastaviť heslo' }));
  expect(await screen.findByText('Heslá sa nezhodujú.')).toBeInTheDocument();
  expect(reset).not.toHaveBeenCalled();
});

it('reset page: invalid_token shows the expiry text', async () => {
  mockFetch({
    'GET /api/me': unauthorized,
    'POST /api/auth/reset': () => jsonResponse({ error: 'invalid_token' }, 400),
  });
  const user = userEvent.setup();
  renderAt('/nove-heslo/tok123');
  await user.type(await screen.findByLabelText('Nové heslo'), 'heslo-jedna');
  await user.type(screen.getByLabelText('Zopakuj heslo'), 'heslo-jedna');
  await user.click(screen.getByRole('button', { name: 'Nastaviť heslo' }));
  expect(await screen.findByText('Odkaz je neplatný alebo vypršal. Požiadaj správcu o nový.')).toBeInTheDocument();
});

it('reset page: success posts token and password, then goes home', async () => {
  let body: unknown;
  let meCalls = 0;
  mockFetch({
    'GET /api/me': () => (meCalls++ === 0 ? unauthorized() : jsonResponse(baseMe)),
    'POST /api/auth/reset': (init) => {
      body = JSON.parse(init!.body as string);
      return jsonResponse(baseMe);
    },
    'GET /api/recipes': () => jsonResponse([]),
    'GET /api/categories': () => jsonResponse([]),
  });
  const user = userEvent.setup();
  renderAt('/nove-heslo/tok123');
  await user.type(await screen.findByLabelText('Nové heslo'), 'heslo-jedna');
  await user.type(screen.getByLabelText('Zopakuj heslo'), 'heslo-jedna');
  await user.click(screen.getByRole('button', { name: 'Nastaviť heslo' }));
  expect(await screen.findByRole('link', { name: 'Kategórie' })).toBeInTheDocument();
  expect(body).toEqual({ token: 'tok123', password: 'heslo-jedna' });
});
