import type { Category } from '@recipes/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { emptyDraft } from '../../src/client/lib/draft';
import { clearPendingDraft, peekPendingDraft, setPendingDraft } from '../../src/client/lib/draft-store';
import { clearPendingImport, peekPendingImport, setPendingImport } from '../../src/client/lib/import-store';
import AddPage from '../../src/client/pages/AddPage';
import ImportPage from '../../src/client/pages/ImportPage';
import { jsonResponse, mockFetch } from './helpers';

// jsdom cannot decode images; the real tiling and sizing are covered in prepare-images.test.ts.
vi.mock('../../src/client/lib/prepare-images', () => ({
  prepareForExtract: vi.fn(async () => [{ mediaType: 'image/jpeg', data: 'AAAA' }]),
  compressForStorage: vi.fn(async () => new Blob(['small'])),
}));

const cats: Category[] = [{ id: 'c1', name: 'Polievky', sortOrder: 0 }];
const extracted = {
  recipe: {
    title: 'Guláš z AI',
    servings: 4,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    ingredientGroups: [],
    steps: ['Varíme'],
    categoryNames: ['Polievky'],
  },
  photoUrl: null,
};

beforeEach(() => {
  clearPendingDraft();
  clearPendingImport();
});
afterEach(() => vi.restoreAllMocks());

function renderImport(strict = false) {
  const tree = (
    <MemoryRouter initialEntries={['/citam']}>
      <Routes>
        <Route path="/citam" element={<ImportPage />} />
        <Route path="/novy" element={<p>Formulár</p>} />
        <Route path="/pridat" element={<p>Pridať</p>} />
      </Routes>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

function renderAdd(entries: string[] = ['/pridat']) {
  return render(
    <MemoryRouter initialEntries={entries}>
      <Routes>
        <Route path="/pridat" element={<AddPage />} />
        <Route path="/citam" element={<p>Čítam</p>} />
        <Route path="/novy" element={<p>Formulár</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const extractCalls = () =>
  vi.mocked(fetch).mock.calls.filter(([u, init]) => u === '/api/extract' && init?.method === 'POST');

it('imports text, builds the draft and opens the form', async () => {
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/extract': () => jsonResponse(extracted),
  });
  setPendingImport({ kind: 'text', text: 'Guláš' });
  renderImport();
  expect(screen.getByText('Čítam recept…')).toBeInTheDocument();
  expect(await screen.findByText('Formulár')).toBeInTheDocument();
  const draft = peekPendingDraft();
  expect(draft?.title).toBe('Guláš z AI');
  expect(draft?.categoryIds).toEqual(['c1']);
  expect(draft?.sourceText).toBe('Guláš');
  expect(peekPendingImport()).toBeNull();
  const body = JSON.parse(extractCalls()[0][1]!.body as string);
  expect(body).toEqual({ kind: 'text', text: 'Guláš', categories: ['Polievky'] });
});

it('sends prepared images and stores compressed source files in the draft', async () => {
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/extract': () => jsonResponse(extracted),
  });
  setPendingImport({ kind: 'images', files: [new File(['x'], 'a.png', { type: 'image/png' })] });
  renderImport();
  await screen.findByText('Formulár');
  const draft = peekPendingDraft()!;
  expect(draft.sourceImages).toHaveLength(1);
  expect(draft.sourceImages[0].kind).toBe('file');
  const body = JSON.parse(extractCalls()[0][1]!.body as string);
  expect(body.images).toEqual([{ mediaType: 'image/jpeg', data: 'AAAA' }]);
});

it('shows the limit message on 429 and fills manually without a stale draft', async () => {
  const user = userEvent.setup();
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/extract': () => jsonResponse({ error: 'rate_limited' }, 429),
  });
  setPendingDraft({ ...emptyDraft(), title: 'Starý' });
  setPendingImport({ kind: 'url', url: 'https://x.sk' });
  renderImport();
  expect(
    await screen.findByText('Dnes si už načítal veľa receptov. Skús to zajtra alebo recept vyplň ručne.'),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Vyplniť ručne' }));
  expect(await screen.findByText('Formulár')).toBeInTheDocument();
  expect(peekPendingDraft()).toBeNull();
  expect(peekPendingImport()).toBeNull();
});

it('sends exactly one extract request under StrictMode, and one more per retry', async () => {
  const user = userEvent.setup();
  let n = 0;
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/extract': () => (++n === 1 ? jsonResponse({ error: 'ai_failed' }, 502) : jsonResponse(extracted)),
  });
  setPendingImport({ kind: 'text', text: 'Guláš' });
  renderImport(true);
  await screen.findByRole('alert');
  expect(extractCalls()).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Skúsiť znova' }));
  expect(await screen.findByText('Formulár')).toBeInTheDocument();
  expect(extractCalls()).toHaveLength(2);
});

it('redirects to the add page without a pending import', async () => {
  renderImport();
  expect(await screen.findByText('Pridať')).toBeInTheDocument();
  expect(extractCalls()).toHaveLength(0);
});

it('AddPage shows the question and four options', () => {
  renderAdd();
  expect(screen.getByRole('heading', { name: 'Pridať recept' })).toBeInTheDocument();
  expect(screen.getByText('Odkiaľ máš recept?')).toBeInTheDocument();
  for (const t of ['Z odkazu na stránku', 'Zo skopírovaného textu', 'Napíšem sám']) {
    expect(screen.getByRole('button', { name: new RegExp(t) })).toBeInTheDocument();
  }
  expect(screen.getByLabelText('Z fotky alebo screenshotu')).toHaveAttribute('type', 'file');
});

it('AddPage hands trimmed text over to /citam', async () => {
  const user = userEvent.setup();
  renderAdd();
  await user.click(screen.getByRole('button', { name: /Zo skopírovaného textu/ }));
  await user.type(screen.getByLabelText('Text receptu'), ' Palacinky ');
  await user.click(screen.getByRole('button', { name: 'Načítať recept' }));
  expect(await screen.findByText('Čítam')).toBeInTheDocument();
  expect(peekPendingImport()).toEqual({ kind: 'text', text: 'Palacinky' });
});

it('AddPage adds https:// to a typed link', async () => {
  const user = userEvent.setup();
  renderAdd();
  await user.click(screen.getByRole('button', { name: /Z odkazu na stránku/ }));
  await user.type(screen.getByLabelText('Odkaz'), 'www.recept.sk/gulas');
  await user.click(screen.getByRole('button', { name: 'Načítať recept' }));
  await screen.findByText('Čítam');
  expect(peekPendingImport()).toEqual({ kind: 'url', url: 'https://www.recept.sk/gulas' });
});

it('AddPage link step is a focused single step with a way back', async () => {
  const user = userEvent.setup();
  renderAdd();
  await user.click(screen.getByRole('button', { name: /Z odkazu na stránku/ }));
  expect(screen.getByLabelText('Odkaz')).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Načítať recept' })).toBeDisabled();
  expect(screen.queryByText('Odkiaľ máš recept?')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Späť' }));
  expect(screen.getByText('Odkiaľ máš recept?')).toBeInTheDocument();
});

it('AddPage step comes from the URL and the phone back button returns to the options', async () => {
  const user = userEvent.setup();
  renderAdd(['/pridat', '/pridat?krok=text']);
  expect(screen.getByLabelText('Text receptu')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Späť' }));
  expect(screen.getByText('Odkiaľ máš recept?')).toBeInTheDocument();
});

it('AddPage opening a step pushes history, Späť goes back and focuses the opener', async () => {
  const user = userEvent.setup();
  renderAdd();
  const opener = screen.getByRole('button', { name: /Z odkazu na stránku/ });
  await user.click(opener);
  expect(screen.getByLabelText('Odkaz')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Späť' }));
  expect(screen.getByRole('button', { name: /Z odkazu na stránku/ })).toHaveFocus();
});

it('AddPage photo input is described by its hint', () => {
  renderAdd();
  const input = screen.getByLabelText('Z fotky alebo screenshotu');
  expect(input).toHaveAccessibleDescription('Vyber jednu alebo viac fotiek z telefónu.');
});

it('AddPage passes picked images on', async () => {
  const user = userEvent.setup();
  renderAdd();
  const file = new File(['x'], 'a.png', { type: 'image/png' });
  await user.upload(screen.getByLabelText('Z fotky alebo screenshotu'), file);
  await screen.findByText('Čítam');
  expect(peekPendingImport()).toEqual({ kind: 'images', files: [file] });
});

it('AddPage "Napíšem sám" clears stale draft and import', async () => {
  const user = userEvent.setup();
  setPendingDraft({ ...emptyDraft(), title: 'Starý' });
  setPendingImport({ kind: 'text', text: 'x' });
  renderAdd();
  await user.click(screen.getByRole('button', { name: /Napíšem sám/ }));
  expect(await screen.findByText('Formulár')).toBeInTheDocument();
  expect(peekPendingDraft()).toBeNull();
  expect(peekPendingImport()).toBeNull();
});
