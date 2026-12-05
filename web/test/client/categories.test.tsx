import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/client/App';
import { AuthProvider } from '../../src/client/auth';
import { baseMe, jsonResponse, mockFetch } from './helpers';

function renderCategories() {
  return render(
    <MemoryRouter initialEntries={['/kategorie']}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

it('deletes a category after confirmation and reloads the list', async () => {
  const calls: string[] = [];
  let list = [{ id: 'c1', name: 'Polievky' }];
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/categories': () => jsonResponse(list),
    'DELETE /api/categories/c1': () => {
      calls.push('DELETE');
      list = [];
      return new Response(null, { status: 204 });
    },
  });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const user = userEvent.setup();
  renderCategories();
  await screen.findByText('Polievky');
  await user.click(screen.getByRole('button', { name: 'Zmazať' }));
  expect(confirm).toHaveBeenCalledWith('Zmazať kategóriu „Polievky“? Recepty v nej ostanú.');
  await waitFor(() => expect(screen.queryByText('Polievky')).toBeNull());
  expect(calls).toEqual(['DELETE']);
});

it('does not delete when the confirmation is declined', async () => {
  let deleted = false;
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/categories': () => jsonResponse([{ id: 'c1', name: 'Polievky' }]),
    'DELETE /api/categories/c1': () => {
      deleted = true;
      return new Response(null, { status: 204 });
    },
  });
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  const user = userEvent.setup();
  renderCategories();
  await screen.findByText('Polievky');
  await user.click(screen.getByRole('button', { name: 'Zmazať' }));
  expect(deleted).toBe(false);
});

it('adds a category', async () => {
  let body: unknown;
  let list: { id: string; name: string }[] = [];
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/categories': () => jsonResponse(list),
    'POST /api/categories': (init) => {
      body = JSON.parse(init!.body as string);
      list = [{ id: 'c2', name: 'Dezerty' }];
      return jsonResponse(list[0], 201);
    },
  });
  const user = userEvent.setup();
  renderCategories();
  await user.type(await screen.findByLabelText('Nová kategória'), 'Dezerty');
  await user.click(screen.getByRole('button', { name: 'Pridať' }));
  await screen.findByText('Dezerty');
  expect(body).toEqual({ name: 'Dezerty' });
});

it('renames a category inline', async () => {
  let body: unknown;
  let list = [{ id: 'c1', name: 'Polievky' }];
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/categories': () => jsonResponse(list),
    'PUT /api/categories/c1': (init) => {
      body = JSON.parse(init!.body as string);
      list = [{ id: 'c1', name: 'Vývary' }];
      return new Response(null, { status: 204 });
    },
  });
  const user = userEvent.setup();
  renderCategories();
  await screen.findByText('Polievky');
  await user.click(screen.getByRole('button', { name: 'Premenovať' }));
  const input = screen.getByDisplayValue('Polievky');
  await user.clear(input);
  await user.type(input, 'Vývary');
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  await screen.findByText('Vývary');
  expect(body).toEqual({ name: 'Vývary' });
});

it('shows an error when saving fails', async () => {
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/categories': () => jsonResponse([]),
    'POST /api/categories': () => jsonResponse({ error: 'bad_request' }, 400),
  });
  const user = userEvent.setup();
  renderCategories();
  await user.type(await screen.findByLabelText('Nová kategória'), 'X');
  await user.click(screen.getByRole('button', { name: 'Pridať' }));
  expect(await screen.findByText('Kategóriu sa nepodarilo uložiť.')).toBeInTheDocument();
});

it('shows a load error instead of an empty list when GET fails', async () => {
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/categories': () => jsonResponse({ error: 'internal' }, 500),
  });
  renderCategories();
  expect(await screen.findByText('Kategórie sa nepodarilo načítať.')).toBeInTheDocument();
  expect(screen.queryByRole('list')).toBeNull();
});
