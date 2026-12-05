import type { Category, Recipe } from '@recipes/core';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { useWakeLock } from '../../src/client/lib/wake-lock';
import RecipeDetailPage from '../../src/client/pages/RecipeDetailPage';
import { jsonResponse, mockFetch } from './helpers';

const base: Recipe = {
  id: 'r1', title: 'Hovädzí guláš', servings: 4, prepMinutes: 20, cookMinutes: 90, totalMinutes: 110,
  ingredientGroups: [
    { name: null, items: [
      { amount: 200, amountMax: null, unit: 'g', name: 'múka', note: null },
      { amount: null, amountMax: null, unit: null, name: 'soľ', note: null },
    ] },
  ],
  steps: ['Nakrájaj mäso.', 'Varíme.'], categoryIds: ['c1'], notes: 'Chutí lepšie na druhý deň.',
  photo: 'p1', sourceImages: ['s1'], sourceUrl: 'https://example.com/r', sourceText: null,
  createdAt: '2026-01-01', updatedAt: '2026-01-01',
};
const cats: Category[] = [{ id: 'c1', name: 'Hlavné jedlá', sortOrder: 0 }];

function renderDetail(recipe: Recipe | null, extra: Record<string, () => Response> = {}) {
  mockFetch({
    'GET /api/recipes/r1': () => (recipe ? jsonResponse(recipe) : jsonResponse({ error: 'not_found' }, 404)),
    'GET /api/categories': () => jsonResponse(cats),
    ...extra,
  });
  return render(
    <MemoryRouter initialEntries={['/recept/r1']}>
      <Routes>
        <Route path="/" element={<p>Zoznam</p>} />
        <Route path="/recept/:id" element={<RecipeDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true });
});

it('renders the recipe and scales ingredients with servings', async () => {
  renderDetail(base);
  expect(await screen.findByRole('heading', { name: 'Hovädzí guláš' })).toBeInTheDocument();
  expect(screen.getByText('Hlavné jedlá')).toBeInTheDocument();
  expect(screen.getByText('Príprava: 20 min')).toBeInTheDocument();
  expect(screen.getByText('Varenie: 1 h 30 min')).toBeInTheDocument();
  expect(screen.getByText('Spolu: 1 h 50 min')).toBeInTheDocument();
  expect(screen.getByText('200 g')).toBeInTheDocument();
  expect(screen.getByText('soľ')).toBeInTheDocument();
  expect(screen.getByText('Nakrájaj mäso.')).toBeInTheDocument();
  expect(screen.getByText('Chutí lepšie na druhý deň.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Zdroj' })).toHaveAttribute('target', '_blank');
  expect(screen.getByRole('link', { name: 'Zdroj' })).toHaveAttribute('rel', 'noopener noreferrer');

  const plus = screen.getByRole('button', { name: 'Viac porcií' });
  await userEvent.click(plus);
  await userEvent.click(plus);
  expect(screen.getByTestId('portions')).toHaveTextContent('6');
  expect(screen.getByText('300 g')).toBeInTheDocument();
});

it('does not allow fewer than 1 serving', async () => {
  renderDetail({ ...base, servings: 1 });
  expect(await screen.findByRole('button', { name: 'Menej porcií' })).toBeDisabled();
});

it('has no serving controls without servings, and an ingredient without amount has no number', async () => {
  renderDetail({ ...base, servings: null });
  await screen.findByRole('heading', { name: 'Hovädzí guláš' });
  expect(screen.queryByRole('button', { name: 'Viac porcií' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Menej porcií' })).not.toBeInTheDocument();
  const salt = screen.getByText('soľ').closest('li') as HTMLElement;
  expect(salt.querySelector('.amount')).toBeNull();
});

it('shows not-found with a link back', async () => {
  renderDetail(null);
  expect(await screen.findByText('Recept sa nenašiel.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Späť na recepty' })).toHaveAttribute('href', '/');
});

it('deletes after confirmation and returns to the list', async () => {
  const del = vi.fn(() => new Response(null, { status: 204 }));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  renderDetail(base, { 'DELETE /api/recipes/r1': del });
  await userEvent.click(await screen.findByRole('button', { name: 'Zmazať' }));
  expect(confirm).toHaveBeenCalledWith('Zmazať recept „Hovädzí guláš“?');
  expect(await screen.findByText('Zoznam')).toBeInTheDocument();
  expect(del).toHaveBeenCalledTimes(1);
});

it('does not delete when the confirmation is declined', async () => {
  const del = vi.fn(() => new Response(null, { status: 204 }));
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  renderDetail(base, { 'DELETE /api/recipes/r1': del });
  await userEvent.click(await screen.findByRole('button', { name: 'Zmazať' }));
  expect(del).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Hovädzí guláš' })).toBeInTheDocument();
});

function stubWakeLock(request: () => Promise<unknown>) {
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
}

it('useWakeLock requests a screen lock, re-requests when visible, and releases on unmount', async () => {
  const release = vi.fn(async () => undefined);
  const request = vi.fn(async () => ({ release }));
  stubWakeLock(request);
  const { unmount } = renderHook(() => useWakeLock(true));
  await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
  document.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  unmount();
  expect(release).toHaveBeenCalled();
});

it('useWakeLock is a no-op when inactive, unsupported or rejected', async () => {
  const request = vi.fn(async () => ({ release: async () => undefined }));
  stubWakeLock(request);
  renderHook(() => useWakeLock(false));
  expect(request).not.toHaveBeenCalled();

  Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true });
  expect(() => renderHook(() => useWakeLock(true))).not.toThrow();

  const rejecting = vi.fn(async () => {
    throw new Error('denied');
  });
  stubWakeLock(rejecting);
  renderHook(() => useWakeLock(true));
  await waitFor(() => expect(rejecting).toHaveBeenCalled());
});

it('shows a notice when the imported photo could not be saved', async () => {
  mockFetch({
    'GET /api/recipes/r1': () => jsonResponse({ ...base, photo: null }),
    'GET /api/categories': () => jsonResponse(cats),
  });
  render(
    <MemoryRouter initialEntries={[{ pathname: '/recept/r1', state: { photoDropped: true } }]}>
      <Routes>
        <Route path="/recept/:id" element={<RecipeDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Fotku z pôvodnej stránky sa nepodarilo uložiť. Môžeš ju pridať ručne v úprave receptu.',
  );
});

it('shows no notice by default', async () => {
  renderDetail(base);
  await screen.findByRole('heading', { name: 'Hovädzí guláš' });
  expect(screen.queryByRole('status')).toBeNull();
});
