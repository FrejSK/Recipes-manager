import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { App } from '../../src/client/App';

it('vykreslí App bez chyby', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: 'Recepty' })).toBeInTheDocument();
});
