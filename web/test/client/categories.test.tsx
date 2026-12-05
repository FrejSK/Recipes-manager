import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/client/App';
import { AuthProvider } from '../../src/client/auth';
import RecipeForm from '../../src/client/components/RecipeForm';
import { emptyDraft } from '../../src/client/lib/draft';
import { baseMe, jsonResponse, mockFetch } from './helpers';

type Cat = { id: string; name: string };

const recipe = (id: string, title: string, categoryIds: string[]) => ({
  id, title, servings: null, prepMinutes: null, cookMinutes: null, totalMinutes: null,
  ingredientGroups: [], steps: [], categoryIds, notes: null, photo: null, sourceImages: [],
  createdAt: '', updatedAt: '',
});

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

/** Recipe list with a mutable category list behind the mocked API. */
function listApi(initial: Cat[], extra: Parameters<typeof mockFetch>[0] = {}) {
  const state = { list: initial, bodies: [] as unknown[] };
  mockFetch({
    'GET /api/me': () => jsonResponse(baseMe),
    'GET /api/recipes': () => jsonResponse([recipe('r1', 'Guláš', ['c1']), recipe('r2', 'Torta', ['c2'])]),
    'GET /api/categories': () => jsonResponse(state.list),
    ...extra,
  });
  return state;
}

it('redirects /kategorie to the recipe list', async () => {
  listApi([]);
  renderAt('/kategorie');
  expect(await screen.findByRole('heading', { name: 'Recepty' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Kategórie' })).toBeNull();
});

it('has no Kategórie item in the navigation', async () => {
  listApi([]);
  renderAt('/');
  const nav = await screen.findByRole('navigation');
  expect(within(nav).queryByRole('link', { name: 'Kategórie' })).toBeNull();
});

it('creates a category from the list filter row', async () => {
  const state = listApi([{ id: 'c1', name: 'Polievky' }], {
    'POST /api/categories': (init) => {
      const body = JSON.parse(init!.body as string);
      state.bodies.push(body);
      return jsonResponse({ id: 'c2', name: body.name }, 201);
    },
  });
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: '+ Nová' }));
  await user.type(screen.getByLabelText('Nová kategória'), '  Dezerty {Enter}');
  expect(await screen.findByRole('button', { name: 'Dezerty' })).toBeInTheDocument();
  expect(state.bodies).toEqual([{ name: 'Dezerty' }]);
  expect(screen.queryByLabelText('Nová kategória')).toBeNull();
});

it('does not save an empty name and Esc cancels', async () => {
  const state = listApi([{ id: 'c1', name: 'Polievky' }], {
    'POST /api/categories': () => {
      state.bodies.push('called');
      return jsonResponse({ id: 'x', name: 'x' }, 201);
    },
  });
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: '+ Nová' }));
  await user.type(screen.getByLabelText('Nová kategória'), '   {Enter}');
  expect(state.bodies).toEqual([]);
  expect(screen.getByLabelText('Nová kategória')).toBeInTheDocument();
  await user.type(screen.getByLabelText('Nová kategória'), 'Niečo{Escape}');
  expect(screen.queryByLabelText('Nová kategória')).toBeNull();
  expect(screen.getByRole('button', { name: '+ Nová' })).toBeInTheDocument();
  expect(state.bodies).toEqual([]);
});

it('shows an alert when saving a new category fails', async () => {
  listApi([], { 'POST /api/categories': () => jsonResponse({ error: 'bad_request' }, 400) });
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: '+ Nová' }));
  await user.type(screen.getByLabelText('Nová kategória'), 'X{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Kategóriu sa nepodarilo uložiť.');
  expect(screen.getByLabelText('Nová kategória')).toHaveValue('X');
});

it('renames a category in edit mode', async () => {
  let body: unknown;
  listApi([{ id: 'c1', name: 'Polievky' }], {
    'PUT /api/categories/c1': (init) => {
      body = JSON.parse(init!.body as string);
      return new Response(null, { status: 204 });
    },
  });
  const user = userEvent.setup();
  renderAt('/');
  await screen.findByRole('button', { name: 'Polievky' });
  await user.click(screen.getByRole('button', { name: 'Upraviť' }));
  expect(screen.queryByRole('button', { name: 'Polievky' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Premenovať Polievky' }));
  const input = screen.getByDisplayValue('Polievky');
  await user.clear(input);
  await user.type(input, 'Vývary{Enter}');
  expect(await screen.findByText('Vývary')).toBeInTheDocument();
  expect(body).toEqual({ name: 'Vývary' });
  await user.click(screen.getByRole('button', { name: 'Hotovo' }));
  expect(screen.getByRole('button', { name: 'Vývary' })).toBeInTheDocument();
});

it('Esc cancels a rename without saving', async () => {
  let called = false;
  listApi([{ id: 'c1', name: 'Polievky' }], {
    'PUT /api/categories/c1': () => {
      called = true;
      return new Response(null, { status: 204 });
    },
  });
  const user = userEvent.setup();
  renderAt('/');
  await screen.findByRole('button', { name: 'Polievky' });
  await user.click(screen.getByRole('button', { name: 'Upraviť' }));
  await user.click(screen.getByRole('button', { name: 'Premenovať Polievky' }));
  await user.type(screen.getByDisplayValue('Polievky'), 'xyz{Escape}');
  expect(screen.getByText('Polievky')).toBeInTheDocument();
  expect(screen.queryByDisplayValue('Polievkyxyz')).toBeNull();
  expect(called).toBe(false);
});

it('deletes a category after confirmation', async () => {
  let deleted = false;
  listApi([{ id: 'c1', name: 'Polievky' }], {
    'DELETE /api/categories/c1': () => {
      deleted = true;
      return new Response(null, { status: 204 });
    },
  });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const user = userEvent.setup();
  renderAt('/');
  await screen.findByRole('button', { name: 'Polievky' });
  await user.click(screen.getByRole('button', { name: 'Upraviť' }));
  await user.click(screen.getByRole('button', { name: 'Zmazať Polievky' }));
  expect(confirm).toHaveBeenCalledWith('Zmazať kategóriu „Polievky“? Recepty v nej ostanú.');
  await waitFor(() => expect(screen.queryByText('Polievky')).toBeNull());
  expect(deleted).toBe(true);
});

it('does not delete when the confirmation is declined', async () => {
  let deleted = false;
  listApi([{ id: 'c1', name: 'Polievky' }], {
    'DELETE /api/categories/c1': () => {
      deleted = true;
      return new Response(null, { status: 204 });
    },
  });
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  const user = userEvent.setup();
  renderAt('/');
  await screen.findByRole('button', { name: 'Polievky' });
  await user.click(screen.getByRole('button', { name: 'Upraviť' }));
  await user.click(screen.getByRole('button', { name: 'Zmazať Polievky' }));
  expect(deleted).toBe(false);
  expect(screen.getByText('Polievky')).toBeInTheDocument();
});

it('shows an alert when deleting fails', async () => {
  listApi([{ id: 'c1', name: 'Polievky' }], {
    'DELETE /api/categories/c1': () => jsonResponse({ error: 'internal' }, 500),
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const user = userEvent.setup();
  renderAt('/');
  await screen.findByRole('button', { name: 'Polievky' });
  await user.click(screen.getByRole('button', { name: 'Upraviť' }));
  await user.click(screen.getByRole('button', { name: 'Zmazať Polievky' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Kategóriu sa nepodarilo zmazať.');
  expect(screen.getByText('Polievky')).toBeInTheDocument();
});

it('resets the filter to Všetko when the selected category is deleted', async () => {
  listApi(
    [
      { id: 'c1', name: 'Polievky' },
      { id: 'c2', name: 'Dezerty' },
    ],
    { 'DELETE /api/categories/c1': () => new Response(null, { status: 204 }) },
  );
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: 'Polievky' }));
  expect(screen.queryByText('Torta')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Upraviť' }));
  await user.click(screen.getByRole('button', { name: 'Zmazať Polievky' }));
  await waitFor(() => expect(screen.queryByText('Polievky')).toBeNull());
  await user.click(screen.getByRole('button', { name: 'Hotovo' }));
  expect(screen.getByRole('button', { name: 'Všetko' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Torta')).toBeInTheDocument();
  expect(screen.getByText('Guláš')).toBeInTheDocument();
});

it('does not filter while editing', async () => {
  listApi([{ id: 'c1', name: 'Polievky' }]);
  const user = userEvent.setup();
  renderAt('/');
  await screen.findByRole('button', { name: 'Polievky' });
  await user.click(screen.getByRole('button', { name: 'Upraviť' }));
  expect(screen.queryByRole('button', { name: 'Všetko' })).toBeNull();
  await user.click(screen.getByText('Polievky'));
  expect(screen.getByText('Torta')).toBeInTheDocument();
});

it('shows a load error when categories cannot be loaded', async () => {
  listApi([], { 'GET /api/categories': () => jsonResponse({ error: 'internal' }, 500) });
  renderAt('/');
  expect(await screen.findByText('Kategórie sa nepodarilo načítať.')).toBeInTheDocument();
  expect(await screen.findByText('Guláš')).toBeInTheDocument();
});

it('creates a category from the recipe form and selects it for the recipe', async () => {
  mockFetch({
    'POST /api/categories': () => jsonResponse({ id: 'c9', name: 'Dezerty' }, 201),
  });
  const onSave = vi.fn(async () => {});
  const user = userEvent.setup();
  render(
    <RecipeForm
      initial={{ ...emptyDraft(), title: 'Torta' }}
      categories={[{ id: 'c1', name: 'Polievky', sortOrder: 0 }]}
      onSave={onSave}
    />,
  );
  await user.click(screen.getByRole('button', { name: '+ Nová kategória' }));
  await user.type(screen.getByLabelText('Nová kategória'), 'Dezerty{Enter}');
  const chip = await screen.findByRole('button', { name: 'Dezerty' });
  expect(chip).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Polievky' })).toHaveAttribute('aria-pressed', 'false');
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  expect((onSave.mock.calls[0] as unknown[])[0]).toMatchObject({ categoryIds: ['c9'] });
});

it('shows an alert in the recipe form when saving a category fails', async () => {
  mockFetch({ 'POST /api/categories': () => jsonResponse({ error: 'bad_request' }, 400) });
  const user = userEvent.setup();
  render(<RecipeForm initial={emptyDraft()} categories={[]} onSave={async () => {}} />);
  await user.click(screen.getByRole('button', { name: '+ Nová kategória' }));
  await user.type(screen.getByLabelText('Nová kategória'), 'X{Enter}');
  expect(await screen.findByText('Kategóriu sa nepodarilo uložiť.')).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.queryByLabelText('Nová kategória')).toBeNull();
});
