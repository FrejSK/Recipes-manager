import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/client/App';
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

async function fillLogin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('E-mail'), 'a@b.sk');
  await user.type(screen.getByLabelText('Heslo'), 'zleheslo1');
  await user.click(screen.getByRole('button', { name: 'Prihlásiť sa' }));
}

it('registration sends email, name and password with the CSRF header', async () => {
  let body: unknown;
  let headers: Headers | undefined;
  let meCalls = 0;
  mockFetch({
    'GET /api/me': () => (meCalls++ === 0 ? unauthorized() : jsonResponse(baseMe)),
    'POST /api/auth/register': (init) => {
      body = JSON.parse(init!.body as string);
      headers = new Headers(init!.headers);
      return jsonResponse(baseMe, 201);
    },
  });
  const user = userEvent.setup();
  renderAt('/prihlasenie');
  await user.click(await screen.findByRole('button', { name: 'Nemáš účet? Zaregistruj sa' }));
  await user.type(screen.getByLabelText('Meno'), 'Anna');
  await user.type(screen.getByLabelText('E-mail'), 'a@b.sk');
  await user.type(screen.getByLabelText('Heslo'), 'tajneheslo');
  await user.click(screen.getByRole('button', { name: 'Zaregistrovať sa' }));
  await waitFor(() => expect(body).toEqual({ email: 'a@b.sk', name: 'Anna', password: 'tajneheslo' }));
  expect(headers!.get('X-Requested-With')).toBe('recepty');
  expect(await screen.findByRole('heading', { name: 'Recepty' })).toBeInTheDocument();
});

it('shows the invalid credentials message', async () => {
  mockFetch({
    'GET /api/me': unauthorized,
    'POST /api/auth/login': () => jsonResponse({ error: 'invalid_credentials' }, 401),
  });
  renderAt('/prihlasenie');
  await fillLogin(userEvent.setup());
  expect(await screen.findByText('Nesprávny e-mail alebo heslo.')).toBeInTheDocument();
});

it.each([
  ['too_many_attempts', 429, 'Priveľa pokusov. Skús to o 15 minút.'],
  ['bad_request', 400, 'Skontroluj e-mail a meno.'],
  ['weak_password', 400, 'Heslo musí mať aspoň 8 znakov.'],
  ['internal', 500, 'Niečo sa pokazilo. Skús to znova.'],
])('maps %s to a Slovak message', async (code, status, text) => {
  mockFetch({
    'GET /api/me': unauthorized,
    'POST /api/auth/login': () => jsonResponse({ error: code }, status),
  });
  renderAt('/prihlasenie');
  await fillLogin(userEvent.setup());
  expect(await screen.findByText(text)).toBeInTheDocument();
});

it('shows email_taken on registration', async () => {
  mockFetch({
    'GET /api/me': unauthorized,
    'POST /api/auth/register': () => jsonResponse({ error: 'email_taken' }, 409),
  });
  const user = userEvent.setup();
  renderAt('/prihlasenie');
  await user.click(await screen.findByRole('button', { name: 'Nemáš účet? Zaregistruj sa' }));
  await user.type(screen.getByLabelText('Meno'), 'Anna');
  await user.type(screen.getByLabelText('E-mail'), 'a@b.sk');
  await user.type(screen.getByLabelText('Heslo'), 'tajneheslo');
  await user.click(screen.getByRole('button', { name: 'Zaregistrovať sa' }));
  expect(await screen.findByText('Tento e-mail už je zaregistrovaný. Prihlás sa.')).toBeInTheDocument();
});

it('shows a network error message when fetch throws', async () => {
  mockFetch({
    'GET /api/me': unauthorized,
    'POST /api/auth/login': () => {
      throw new TypeError('failed');
    },
  });
  renderAt('/prihlasenie');
  await fillLogin(userEvent.setup());
  expect(await screen.findByText('Nepodarilo sa spojiť so serverom.')).toBeInTheDocument();
});

it('shows the Google failure text for ?chyba=google and links to Google login', async () => {
  mockFetch({ 'GET /api/me': unauthorized });
  renderAt('/prihlasenie?chyba=google');
  expect(await screen.findByText('Prihlásenie cez Google sa nepodarilo.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Prihlásiť sa cez Google' })).toHaveAttribute('href', '/api/auth/google');
});

it('redirects an approved user away from the login page', async () => {
  mockFetch({ 'GET /api/me': () => jsonResponse(baseMe) });
  renderAt('/prihlasenie');
  expect(await screen.findByRole('heading', { name: 'Recepty' })).toBeInTheDocument();
});
