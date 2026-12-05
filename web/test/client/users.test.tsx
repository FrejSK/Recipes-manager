import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import type { AdminUser } from '../../src/shared/api-types';
import { AppRoutes } from '../../src/client/App';
import { AuthProvider } from '../../src/client/auth';
import { baseMe, jsonResponse, mockFetch } from './helpers';

const admin = { ...baseMe, id: 'admin', name: 'Admin', isAdmin: true, hasGoogle: true, pendingCount: 2 };

function u(over: Partial<AdminUser>): AdminUser {
  return {
    id: 'x', email: 'x@y.sk', name: 'X', status: 'approved', hasPassword: true, hasGoogle: false,
    createdAt: '2026-12-01T10:00:00.000Z', recipeCount: 0, ...over,
  };
}

function renderUsers() {
  return render(
    <MemoryRouter initialEntries={['/pouzivatelia']}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  vi.restoreAllMocks();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete (navigator as unknown as Record<string, unknown>).clipboard;
});

const baseUsers = [
  u({ id: 'p1', name: 'Petra', email: 'petra@y.sk', status: 'pending' }),
  u({ id: 'p2', name: 'Gabo', email: 'gabo@y.sk', status: 'pending', hasPassword: false, hasGoogle: true }),
  u({ id: 'admin', name: 'Admin', email: 'a@b.sk', hasGoogle: true, recipeCount: 1 }),
  u({ id: 'a2', name: 'Anna', email: 'anna@y.sk', recipeCount: 3 }),
  u({ id: 'r1', name: 'Rado', email: 'rado@y.sk', status: 'rejected' }),
];

it('shows sections, pending first, no buttons on own row', async () => {
  mockFetch({ 'GET /api/me': () => jsonResponse(admin), 'GET /api/admin/users': () => jsonResponse(baseUsers) });
  renderUsers();
  expect(await screen.findByRole('heading', { name: 'Čakajú na schválenie (2)' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Schválení (2)' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Zamietnutí a zablokovaní (1)' })).toBeInTheDocument();
  expect(screen.getByText('Google – e-mail overený')).toBeInTheDocument();
  expect(screen.getByText('heslo – e-mail neoverený')).toBeInTheDocument();
  expect(screen.getAllByText('Over si u človeka, že žiadosť poslal naozaj on.').length).toBeGreaterThan(0);
  expect(screen.getByText('3 recepty')).toBeInTheDocument();
  const rows = screen.getAllByRole('listitem');
  expect(rows[0].textContent).toContain('Petra');
  const ownRow = screen.getByText('Admin', { selector: 'strong' }).closest('li')!;
  expect(within(ownRow).queryAllByRole('button')).toHaveLength(0);
});

it('approve posts, then reloads the list and me', async () => {
  let users = baseUsers;
  let meCalls = 0;
  const approve = vi.fn(() => {
    users = users.map((x) => (x.id === 'p1' ? { ...x, status: 'approved' as const } : x));
    return jsonResponse(users.find((x) => x.id === 'p1'));
  });
  mockFetch({
    'GET /api/me': () => {
      meCalls++;
      return jsonResponse(admin);
    },
    'GET /api/admin/users': () => jsonResponse(users),
    'POST /api/admin/users/p1/approve': approve,
  });
  const user = userEvent.setup();
  renderUsers();
  const row = (await screen.findByText('Petra', { selector: 'strong' })).closest('li')!;
  await user.click(within(row).getByRole('button', { name: 'Schváliť' }));
  expect(await screen.findByRole('heading', { name: 'Čakajú na schválenie (1)' })).toBeInTheDocument();
  expect(approve).toHaveBeenCalledTimes(1);
  expect(meCalls).toBe(2);
});

it('reset link shows the URL and copies it', async () => {
  mockFetch({
    'GET /api/me': () => jsonResponse(admin),
    'GET /api/admin/users': () => jsonResponse(baseUsers),
    'POST /api/admin/users/a2/reset-link': () => jsonResponse({ url: 'https://x.sk/nove-heslo/abc' }),
  });
  const user = userEvent.setup();
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  renderUsers();
  const row = (await screen.findByText('Anna', { selector: 'strong' })).closest('li')!;
  await user.click(within(row).getByRole('button', { name: 'Odkaz na nové heslo' }));
  expect(await within(row).findByText('https://x.sk/nove-heslo/abc')).toBeInTheDocument();
  await user.click(within(row).getByRole('button', { name: 'Kopírovať' }));
  expect(writeText).toHaveBeenCalledWith('https://x.sk/nove-heslo/abc');
  expect(await within(row).findByText('Skopírované.')).toBeInTheDocument();
});

it('shows an error when an action fails', async () => {
  mockFetch({
    'GET /api/me': () => jsonResponse(admin),
    'GET /api/admin/users': () => jsonResponse(baseUsers),
    'POST /api/admin/users/r1/approve': () => jsonResponse({ error: 'invalid_transition' }, 409),
  });
  const user = userEvent.setup();
  renderUsers();
  const row = (await screen.findByText('Rado', { selector: 'strong' })).closest('li')!;
  await user.click(within(row).getByRole('button', { name: 'Schváliť' }));
  expect(await screen.findByText('Akciu sa nepodarilo vykonať.')).toBeInTheDocument();
});

it('non-admin is redirected away', async () => {
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/recipes': () => jsonResponse([]),
    'GET /api/categories': () => jsonResponse([]),
  });
  renderUsers();
  expect(await screen.findByRole('link', { name: 'Kategórie' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: /Schválení/ })).toBeNull();
});

it('shows a load error when reloading the list fails and clears it after a successful reload', async () => {
  let listFails = false;
  mockFetch({
    'GET /api/me': () => jsonResponse(admin),
    'GET /api/admin/users': () => (listFails ? jsonResponse({ error: 'internal' }, 500) : jsonResponse(baseUsers)),
    'POST /api/admin/users/p1/approve': () => jsonResponse(baseUsers[0]),
    'POST /api/admin/users/p2/reject': () => jsonResponse(baseUsers[1]),
  });
  const user = userEvent.setup();
  renderUsers();
  const p1 = (await screen.findByText('Petra', { selector: 'strong' })).closest('li')!;
  listFails = true;
  await user.click(within(p1).getByRole('button', { name: 'Schváliť' }));
  expect(await screen.findByText('Používateľov sa nepodarilo načítať.')).toBeInTheDocument();
  expect(screen.queryByText('Akciu sa nepodarilo vykonať.')).toBeNull();
  listFails = false;
  const p2 = screen.getByText('Gabo', { selector: 'strong' }).closest('li')!;
  await user.click(within(p2).getByRole('button', { name: 'Zamietnuť' }));
  await waitFor(() => expect(screen.queryByText('Používateľov sa nepodarilo načítať.')).toBeNull());
});
