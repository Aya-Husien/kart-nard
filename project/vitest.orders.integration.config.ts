import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/orders.integration.e2e-spec.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    maxWorkers: 1,
    sequence: { concurrent: false },
  },
});
