import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'worker',
          environment: 'node',
          include: ['test/worker/**/*.test.ts'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'client',
          environment: 'jsdom',
          include: ['test/client/**/*.test.tsx', 'test/client/**/*.test.ts'],
          setupFiles: ['test/client/setup.ts'],
        },
      },
    ],
  },
});
