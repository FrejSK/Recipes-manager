import type { Category, Recipe } from '@recipes/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import RecipeListPage from '../../src/client/pages/RecipeListPage';
import { jsonResponse, mockFetch } from './helpers';

function recipe(over: Partial<Recipe>): Recipe {
  return {
    id: 'r1', title: 'X', servings: null, prepMinutes: null, cookMinutes: null, totalMinutes: null,
    ingredientGroups: [], steps: [], categoryIds: [], notes: null, photo: null, sourceImages: [],
    sourceUrl: null, sourceText: null, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...over,
  };
}

const cats: Category[] = [
  { id: 'c1', name: 'Polievky', sortOrder: 0 },
  { id: 'c2', name: 'Hlavné jedlá', sortOrder: 1 },
];

function renderList() {
  return render(
    <MemoryRouter>
      <RecipeListPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

const recipes = [
  recipe({ id: 'r1', title: 'Hovädzí guláš', categoryIds: ['c2'], photo: 'img1' }),
  recipe({ id: 'r2', title: 'Kapustnica', categoryIds: ['c1'] }),
];

it('searches ignoring diacritics', async () => {
  mockFetch({
    'GET /api/recipes': () => jsonResponse(recipes),
    'GET /api/categories': () => jsonResponse(cats),
  });
  renderList();
  expect(await screen.findByText('Kapustnica')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Hľadať'), 'gulas');
  expect(screen.getByText('Hovädzí guláš')).toBeInTheDocument();
  expect(screen.queryByText('Kapustnica')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Hovädzí guláš' }).querySelector('img')).toHaveAttribute(
    'src',
    '/api/images/img1',
  );
});

it('shows a no-match message when the filter matches nothing', async () => {
  mockFetch({
    'GET /api/recipes': () => jsonResponse(recipes),
    'GET /api/categories': () => jsonResponse(cats),
  });
  renderList();
  await screen.findByText('Kapustnica');
  await userEvent.type(screen.getByLabelText('Hľadať'), 'zzzz');
  expect(screen.getByText('Nič sa nenašlo.')).toBeInTheDocument();
  expect(screen.queryByText('Zatiaľ tu nie sú žiadne recepty.')).not.toBeInTheDocument();
});

it('lazy-loads thumbnails', async () => {
  mockFetch({
    'GET /api/recipes': () => jsonResponse(recipes),
    'GET /api/categories': () => jsonResponse(cats),
  });
  renderList();
  const img = (await screen.findByRole('link', { name: 'Hovädzí guláš' })).querySelector('img');
  expect(img).toHaveAttribute('loading', 'lazy');
  expect(img).toHaveAttribute('decoding', 'async');
});

it('filters by category tab', async () => {
  mockFetch({
    'GET /api/recipes': () => jsonResponse(recipes),
    'GET /api/categories': () => jsonResponse(cats),
  });
  renderList();
  await screen.findByText('Kapustnica');
  expect(screen.getByRole('button', { name: 'Všetko' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'Polievky' }));
  expect(screen.getByRole('button', { name: 'Polievky' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('Hovädzí guláš')).not.toBeInTheDocument();
  expect(screen.getByText('Kapustnica')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Všetko' }));
  expect(screen.getByText('Hovädzí guláš')).toBeInTheDocument();
});

it('shows the empty state and the add link', async () => {
  mockFetch({
    'GET /api/recipes': () => jsonResponse([]),
    'GET /api/categories': () => jsonResponse(cats),
  });
  renderList();
  expect(await screen.findByText('Zatiaľ tu nie sú žiadne recepty.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Pridať recept' })).toHaveAttribute('href', '/pridat');
});

it('shows an error when loading fails', async () => {
  mockFetch({ 'GET /api/recipes': () => jsonResponse({ error: 'internal' }, 500) });
  renderList();
  expect(await screen.findByText('Recepty sa nepodarilo načítať.')).toBeInTheDocument();
});
