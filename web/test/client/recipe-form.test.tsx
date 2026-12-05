import { UNIT_CODES } from '@recipes/core';
import type { Category, Recipe } from '@recipes/core';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest';

import IngredientsEditor from '../../src/client/components/IngredientsEditor';
import RecipeForm from '../../src/client/components/RecipeForm';
import { emptyDraft, type RecipeDraft } from '../../src/client/lib/draft';
import { clearPendingDraft, peekPendingDraft, setPendingDraft } from '../../src/client/lib/draft-store';
import type { FormGroup } from '../../src/client/lib/form-state';
import RecipeEditorPage from '../../src/client/pages/RecipeEditorPage';
import { jsonResponse, mockFetch } from './helpers';

// jsdom cannot decode images; the real compression is covered in prepare-images.test.ts.
vi.mock('../../src/client/lib/prepare-images', () => ({ compressForStorage: vi.fn(async (f: Blob) => f) }));

const cats: Category[] = [
  { id: 'c1', name: 'Polievky', sortOrder: 0 },
  { id: 'c2', name: 'Hlavné jedlá', sortOrder: 1 },
];

let createObjectURL: MockInstance<(obj: Blob | MediaSource) => string>;
let revokeObjectURL: MockInstance<(url: string) => void>;
beforeEach(() => {
  // jsdom has no object URLs; define them first so they can be spied on.
  URL.createObjectURL ??= () => '';
  URL.revokeObjectURL ??= () => {};
  let n = 0;
  createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++n}`);
  revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function setup(initial: RecipeDraft = emptyDraft(), onSave = vi.fn(async (_d: RecipeDraft) => {})) {
  const view = render(<RecipeForm initial={initial} categories={cats} onSave={onSave} />);
  return { onSave, ...view };
}

it('requires a title and saves nothing', async () => {
  const user = userEvent.setup();
  const { onSave } = setup();
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('Recept musí mať názov.')).toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
});

it('parses decimal comma in amounts and edits unit, categories and steps', async () => {
  const user = userEvent.setup();
  const { onSave } = setup({ ...emptyDraft(), title: 'Guláš' });
  await user.type(screen.getByLabelText('Porcie'), '4');
  await user.click(screen.getByRole('button', { name: 'Polievky' }));
  await user.click(screen.getByRole('button', { name: 'Pridať surovinu' }));
  await user.type(screen.getByLabelText('Množstvo'), '1,5');
  await user.type(screen.getByLabelText('Názov', { selector: 'input[placeholder="Názov"]' }), 'mäso');
  await user.selectOptions(screen.getByLabelText('Jednotka'), 'ČL');
  await user.click(screen.getByRole('button', { name: 'Pridať krok' }));
  await user.click(screen.getByRole('button', { name: 'Pridať krok' }));
  await user.type(screen.getByLabelText('Krok 1'), 'Prvý');
  await user.type(screen.getByLabelText('Krok 2'), 'Druhý');
  await user.click(screen.getAllByRole('button', { name: 'Posunúť hore' })[1]);
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  const d = onSave.mock.calls[0][0];
  expect(d.servings).toBe(4);
  expect(d.categoryIds).toEqual(['c1']);
  expect(d.ingredientGroups[0].items[0]).toEqual({ amount: 1.5, amountMax: null, unit: 'CL', name: 'mäso', note: null });
  expect(d.steps).toEqual(['Druhý', 'Prvý']);
});

it('offers every unit plus an empty option', () => {
  render(<IngredientsEditor groups={[{ key: 'g', name: '', items: [{ key: 'i', amount: '', amountMax: '', unit: null, name: '', note: '' }] }]} onChange={() => {}} />);
  const options = within(screen.getByLabelText('Jednotka')).getAllByRole('option');
  expect(options[0]).toHaveTextContent('—');
  expect(options.map((o) => o.textContent)).toContain('šálka');
  expect(options).toHaveLength(UNIT_CODES.length + 1);
});

it('picks and removes a photo, revoking the preview URL', async () => {
  const user = userEvent.setup();
  const { onSave } = setup({ ...emptyDraft(), title: 'Guláš' });
  const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
  await user.upload(screen.getByLabelText('Pridať fotku'), file);
  expect(await screen.findByAltText('Fotka receptu')).toHaveAttribute('src', 'blob:1');
  await user.click(screen.getByRole('button', { name: 'Odstrániť fotku' }));
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:1');
  expect(screen.queryByAltText('Fotka receptu')).toBeNull();
  await user.upload(screen.getByLabelText('Pridať fotku'), file);
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(onSave.mock.calls[0][0].photo).toMatchObject({ kind: 'file', file });
});

it('revokes a picked preview on unmount', async () => {
  const user = userEvent.setup();
  const { unmount } = setup();
  await user.upload(screen.getByLabelText('Pridať fotku'), new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
  await screen.findByAltText('Fotka receptu');
  unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:1');
});

it('shows save errors and keeps the form contents', async () => {
  const user = userEvent.setup();
  const { ApiError } = await import('../../src/client/api');
  const onSave = vi.fn().mockRejectedValueOnce(new ApiError(413, 'image_too_large')).mockRejectedValueOnce(new Error('x'));
  setup({ ...emptyDraft(), title: 'Guláš' }, onSave);
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('Obrázok je príliš veľký (najviac 5 MB).')).toBeInTheDocument();
  expect(screen.getByLabelText('Názov', { selector: 'input' })).toHaveValue('Guláš');
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('Recept sa nepodarilo uložiť.')).toBeInTheDocument();
});

it('shows the originals strip', () => {
  render(
    <RecipeForm
      initial={{ ...emptyDraft(), title: 'X' }}
      categories={cats}
      onSave={async () => {}}
      originals={[{ kind: 'remote', url: 'https://x/a.jpg' }]}
    />,
  );
  expect(screen.getAllByAltText('Originál')).toHaveLength(1);
});

it('deletes an empty group at once but asks before deleting one with ingredients', async () => {
  const user = userEvent.setup();
  const item = { key: 'i1', amount: '', amountMax: '', unit: null, name: 'múka', note: '' } as const;
  const groups: FormGroup[] = [
    { key: 'g1', name: 'Cesto', items: [item] },
    { key: 'g2', name: '', items: [] },
  ];
  const onChange = vi.fn();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<IngredientsEditor groups={groups} onChange={onChange} />);
  const del = screen.getAllByRole('button', { name: 'Zmazať skupinu' });
  await user.click(del[1]);
  expect(confirm).not.toHaveBeenCalled();
  expect(onChange).toHaveBeenLastCalledWith([groups[0]]);
  await user.click(del[0]);
  expect(onChange).toHaveBeenCalledTimes(1);
  await user.click(del[0]);
  expect(onChange).toHaveBeenLastCalledWith([groups[1]]);
});

function renderPage(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/recept/:id" element={<p>Detail</p>} />
        <Route path="/recept/:id/upravit" element={<RecipeEditorPage />} />
        <Route path="/novy" element={<RecipeEditorPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const stored: Recipe = {
  ...emptyDraft(), title: 'Guláš', id: 'r1', createdAt: '', updatedAt: '', photo: 'p1', sourceImages: ['s1'],
};

it('editing sends PUT with the original stored images and goes to the detail', async () => {
  const user = userEvent.setup();
  let sent: RequestInit | undefined;
  mockFetch({
    'GET /api/recipes/r1': () => jsonResponse(stored),
    'GET /api/categories': () => jsonResponse(cats),
    'PUT /api/recipes/r1': (init) => {
      sent = init;
      return jsonResponse(stored);
    },
  });
  renderPage('/recept/r1/upravit');
  expect(await screen.findByLabelText('Názov', { selector: 'input' })).toHaveValue('Guláš');
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('Detail')).toBeInTheDocument();
  const body = sent!.body as FormData;
  const payload = JSON.parse(body.get('recipe') as string);
  expect(payload.photo).toEqual({ kind: 'stored', id: 'p1' });
  expect(payload.sourceImages).toEqual([{ kind: 'stored', id: 's1' }]);
});

it('creating sends POST, using a pending imported draft', async () => {
  const user = userEvent.setup();
  let sent: RequestInit | undefined;
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/recipes': (init) => {
      sent = init;
      return jsonResponse({ ...stored, id: 'new' }, 201);
    },
  });
  setPendingDraft({ ...emptyDraft(), title: 'Z importu', photo: { kind: 'remote', url: 'https://x/p.jpg' } });
  renderPage('/novy');
  expect(await screen.findByLabelText('Názov', { selector: 'input' })).toHaveValue('Z importu');
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('Detail')).toBeInTheDocument();
  const payload = JSON.parse((sent!.body as FormData).get('recipe') as string);
  expect(payload.photo).toEqual({ kind: 'remote', url: 'https://x/p.jpg' });
});

it('keeps an imported draft under StrictMode and clears the store only after a successful save', async () => {
  const user = userEvent.setup();
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/recipes': () => jsonResponse({ ...stored, id: 'new' }, 201),
  });
  setPendingDraft({ ...emptyDraft(), title: 'Z importu' });
  render(
    <StrictMode>
      <MemoryRouter initialEntries={['/novy']}>
        <Routes>
          <Route path="/recept/:id" element={<p>Detail</p>} />
          <Route path="/novy" element={<RecipeEditorPage />} />
        </Routes>
      </MemoryRouter>
    </StrictMode>,
  );
  expect(await screen.findByLabelText('Názov', { selector: 'input' })).toHaveValue('Z importu');
  expect(peekPendingDraft()).not.toBeNull();
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('Detail')).toBeInTheDocument();
  expect(peekPendingDraft()).toBeNull();
});

it('gives a remounted /novy fresh, non-revoked previews while the draft is still in the store', async () => {
  mockFetch({ 'GET /api/categories': () => jsonResponse(cats) });
  setPendingDraft({
    ...emptyDraft(), title: 'Z importu',
    photo: { kind: 'file', file: new Blob(['p']) },
    sourceImages: [{ kind: 'file', file: new Blob(['x']) }],
  });
  const first = renderPage('/novy');
  const original = await screen.findByAltText('Originál');
  expect(original).toHaveAttribute('src', expect.stringMatching(/^blob:/));
  const firstUrls = [original.getAttribute('src'), screen.getByAltText('Fotka receptu').getAttribute('src')];
  first.unmount();
  expect(revokeObjectURL.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(firstUrls));

  renderPage('/novy');
  const again = await screen.findByAltText('Originál');
  const revoked = revokeObjectURL.mock.calls.map((c) => c[0]);
  const urls = [again.getAttribute('src'), screen.getByAltText('Fotka receptu').getAttribute('src')];
  expect(urls.every((u) => u && !revoked.includes(u) && !firstUrls.includes(u))).toBe(true);
  expect(createObjectURL).toHaveBeenCalledTimes(4);
  clearPendingDraft();
});

function renderWithState(path: string) {
  const Probe = () => <p>{JSON.stringify(useLocation().state)}</p>;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/recept/:id" element={<Probe />} />
        <Route path="/novy" element={<RecipeEditorPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

it('flags the detail when an imported remote photo was not saved', async () => {
  const user = userEvent.setup();
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/recipes': () => jsonResponse({ ...stored, id: 'new', photo: null }, 201),
  });
  setPendingDraft({ ...emptyDraft(), title: 'Z importu', photo: { kind: 'remote', url: 'https://x/p.jpg' } });
  renderWithState('/novy');
  await user.click(await screen.findByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('{"photoDropped":true}')).toBeInTheDocument();
  clearPendingDraft();
});

it('does not flag the detail when the remote photo was saved', async () => {
  const user = userEvent.setup();
  mockFetch({
    'GET /api/categories': () => jsonResponse(cats),
    'POST /api/recipes': () => jsonResponse({ ...stored, id: 'new', photo: 'p9' }, 201),
  });
  setPendingDraft({ ...emptyDraft(), title: 'Z importu', photo: { kind: 'remote', url: 'https://x/p.jpg' } });
  renderWithState('/novy');
  await user.click(await screen.findByRole('button', { name: 'Uložiť' }));
  expect(await screen.findByText('null')).toBeInTheDocument();
  clearPendingDraft();
});
