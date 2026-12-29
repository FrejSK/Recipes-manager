import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import RecipeForm from '../../src/client/components/RecipeForm';
import { emptyDraft, type RecipeDraft } from '../../src/client/lib/draft';
import RecipeDetailPage from '../../src/client/pages/RecipeDetailPage';
import { servingsUnitLabel } from '../../src/shared/servings';
import { jsonResponse, mockFetch } from './helpers';

it.each([[1, 'plech'], [2, 'plechy'], [4, 'plechy'], [5, 'plechov'], [22, 'plechov']])(
  'declines the unit for %i', (n, text) => expect(servingsUnitLabel('tray', n)).toBe(text),
);

async function saveForm(fill: (user: ReturnType<typeof userEvent.setup>) => Promise<void>): Promise<RecipeDraft> {
  const user = userEvent.setup();
  const onSave = vi.fn(async (_d: RecipeDraft) => {});
  render(<RecipeForm initial={{ ...emptyDraft(), title: 'Koláč' }} categories={[]} onSave={onSave} />);
  await fill(user);
  await user.click(screen.getByRole('button', { name: 'Uložiť' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  return onSave.mock.calls[0]![0];
}

it('saves what one portion is', async () => {
  const d = await saveForm(async (user) => {
    await user.type(screen.getByLabelText('Porcie'), '2');
    await user.selectOptions(screen.getByLabelText('Druh porcie'), 'plech');
  });
  expect(d).toMatchObject({ servings: 2, servingsUnit: 'tray' });
});

it('takes a unit without a number as one', async () => {
  const d = await saveForm((user) => user.selectOptions(screen.getByLabelText('Druh porcie'), 'plech'));
  expect(d).toMatchObject({ servings: 1, servingsUnit: 'tray' });
});

it('shows the unit on the recipe and declines it while scaling', async () => {
  mockFetch({
    'GET /api/recipes/r1': () => jsonResponse({
      ...emptyDraft(), id: 'r1', title: 'Koláč', servings: 1, servingsUnit: 'tray', createdAt: '', updatedAt: '',
    }),
    'GET /api/categories': () => jsonResponse([]),
  });
  render(
    <MemoryRouter initialEntries={['/recept/r1']}>
      <Routes>
        <Route path="/recept/:id" element={<RecipeDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByTestId('portions')).toHaveTextContent('1 plech');
  await userEvent.click(screen.getByRole('button', { name: 'Viac porcií' }));
  expect(screen.getByTestId('portions')).toHaveTextContent('2 plechy');
});
