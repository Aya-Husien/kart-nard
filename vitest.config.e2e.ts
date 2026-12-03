import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/orders.integration.e2e-spec.ts',
    ],
  },
});