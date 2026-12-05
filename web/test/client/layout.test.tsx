import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/client/App';
import { AuthProvider } from '../../src/client/auth';
import { baseMe, jsonResponse, mockFetch } from './helpers';

function renderHome(me: typeof baseMe) {
  mockFetch({
    'GET /api/me': () => jsonResponse(me),
    'GET /api/recipes': () => jsonResponse([]),
    'GET /api/categories': () => jsonResponse([]),
  });
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

// One <nav> serves as the top-bar navigation and, on phones, the bottom tab bar (CSS only).
it('renders one navigation whose icons are decorative, with the users item for admins', async () => {
  renderHome({ ...baseMe, isAdmin: true, pendingCount: 0 });
  const nav = await screen.findByRole('navigation');
  const names = within(nav)
    .getAllByRole('link')
    .map((a) => a.textContent);
  expect(names).toEqual(['Recepty', 'Kategórie', 'Účet', 'Používatelia']);
  expect(within(nav).getByRole('link', { name: 'Používatelia' })).toHaveAttribute('href', '/pouzivatelia');
  for (const svg of nav.querySelectorAll('svg')) expect(svg).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getAllByRole('navigation')).toHaveLength(1);
  expect(screen.getByRole('main')).toBeInTheDocument();
});

it('leaves the users item out of the navigation for non-admins', async () => {
  renderHome(baseMe);
  const nav = await screen.findByRole('navigation');
  expect(within(nav).getAllByRole('link')).toHaveLength(3);
  expect(within(nav).queryByRole('link', { name: /Používatelia/ })).not.toBeInTheDocument();
});
