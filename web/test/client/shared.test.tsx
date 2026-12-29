import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/client/App';
import { AuthProvider } from '../../src/client/auth';
import { clearPendingDraft } from '../../src/client/lib/draft-store';
import { clearPendingImport } from '../../src/client/lib/import-store';
import { clearSharedPhoto } from '../../src/client/lib/shared-images';
import { baseMe, jsonResponse, mockFetch } from './helpers';

vi.mock('../../src/client/lib/prepare-images', () => ({
  compressForStorage: vi.fn(async (f: Blob) => f),
  prepareForExtract: vi.fn(async (files: Blob[]) => files.map(() => ({ mediaType: 'image/jpeg', data: 'AA==' }))),
}));

const recipe = (id: string, title: string) => ({
  id, title, servings: 2, servingsUnit: 'tray', prepMinutes: null, cookMinutes: null, totalMinutes: null,
  ingredientGroups: [], steps: [], categoryIds: [], notes: null, photo: 'old', sourceImages: [],
  sourceUrl: null, sourceText: null, createdAt: '', updatedAt: '',
});

let store: Map<string, Response>;
const share = (...names: string[]) => {
  store = new Map(names.map((n, i) => [`/zdielane-obrazky/${i}`, new Response('img', {
    headers: { 'Content-Type': 'image/png', 'X-File-Name': encodeURIComponent(n) },
  })]));
};

beforeEach(() => {
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  vi.stubGlobal('caches', {
    open: async () => ({ keys: async () => [...store.keys()], match: async (k: string) => store.get(k)?.clone() }),
    delete: async () => { store = new Map(); return true; },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearPendingDraft();
  clearPendingImport();
  clearSharedPhoto();
});

const routes = {
  'GET /api/me': () => jsonResponse(baseMe),
  'GET /api/categories': () => jsonResponse([]),
  'GET /api/recipes': () => jsonResponse([recipe('r1', 'Koláč'), recipe('r2', 'Guláš')]),
  'GET /api/recipes/r1': () => jsonResponse(recipe('r1', 'Koláč')),
};

function open(path = '/zdielane') {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    </StrictMode>,
  );
}

it('adds the shared photo to a chosen recipe', async () => {
  share('kolac.png');
  let sent: FormData | null = null;
  mockFetch({
    ...routes,
    'PUT /api/recipes/r1': (init) => {
      sent = init!.body as FormData;
      return jsonResponse({ ...recipe('r1', 'Koláč'), photo: 'new' });
    },
  });
  open();
  await userEvent.click(await screen.findByRole('button', { name: /Použiť ako fotku jedla/ }));
  await userEvent.type(await screen.findByLabelText('Hľadať'), 'kol');
  expect(screen.queryByRole('button', { name: 'Guláš' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Koláč' }));
  expect(await screen.findByText(/Zdieľaná fotka je pridaná/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Uložiť' }));
  await waitFor(() => expect(sent).not.toBeNull());
  const payload = JSON.parse(sent!.get('recipe') as string);
  expect(payload.photo).toEqual({ kind: 'upload', field: 'f0' });
  expect(payload.servingsUnit).toBe('tray');
  expect(store.size).toBe(0);
});

it('starts a new recipe with the shared photo', async () => {
  share('kolac.png');
  mockFetch(routes);
  open();
  await userEvent.click(await screen.findByRole('button', { name: /Použiť ako fotku jedla/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Nový recept s touto fotkou' }));
  expect(await screen.findByRole('heading', { name: 'Nový recept' })).toBeInTheDocument();
  expect(screen.getByAltText('Fotka receptu')).toBeInTheDocument();
});

it('reads a recipe from several shared screenshots', async () => {
  share('1.png', '2.png');
  let body: { kind: string; images: unknown[] } | null = null;
  mockFetch({
    ...routes,
    'POST /api/extract': (init) => {
      body = JSON.parse(init!.body as string);
      return jsonResponse({ error: 'not_a_recipe' }, 422);
    },
  });
  open();
  const read = await screen.findByRole('button', { name: /Prečítať recept/ });
  expect(screen.queryByRole('button', { name: /Použiť ako fotku jedla/ })).not.toBeInTheDocument();
  await userEvent.click(read);
  await waitFor(() => expect(body).not.toBeNull());
  expect(body!.kind).toBe('images');
  expect(body!.images).toHaveLength(2);
});

it('says when nothing arrived', async () => {
  share();
  mockFetch(routes);
  open();
  expect(await screen.findByText('Obrázok sa nepodarilo prevziať. Skús ho zdieľať znova.')).toBeInTheDocument();
});

it('keeps the shared image through login', async () => {
  share('kolac.png');
  let signedIn = false;
  mockFetch({
    ...routes,
    'GET /api/me': () => (signedIn ? jsonResponse(baseMe) : jsonResponse({ error: 'unauthorized' }, 401)),
    'POST /api/auth/login': () => {
      signedIn = true;
      return jsonResponse(baseMe);
    },
  });
  open();
  await userEvent.type(await screen.findByLabelText('E-mail'), 'a@b.sk');
  await userEvent.type(screen.getByLabelText('Heslo'), 'x');
  await userEvent.click(screen.getByRole('button', { name: 'Prihlásiť sa' }));
  expect(await screen.findByRole('heading', { name: 'Zdieľaný obrázok' })).toBeInTheDocument();
});
