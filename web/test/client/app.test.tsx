import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { App } from '../../src/client/App';

it('renders App without crashing', () => {
  render(<App />);
  expect(screen.getByText('Načítavam…')).toBeInTheDocument();
});
