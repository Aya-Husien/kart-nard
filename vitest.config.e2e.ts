import { defineConfig } from 'vitest/config';

// Refuse direct execution against the normal development/production database.
// The runner injects these values before Vitest loads any application module.
const rawUrl = process.env.DATABASE_URL;
const url = rawUrl ? new URL(rawUrl) : undefined;
if (
  process.env.ORDERS_TEST_CONFIRM !== 'YES' ||
  !['development', 'test'].includes(process.env.NODE_ENV ?? '') ||
  !url ||
  !['postgres:', 'postgresql:'].includes(url.protocol) ||
  !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
  !/^\/kart_nard_orders_[0-9a-f]{12}_test$/.test(url.pathname) ||
  [...url.searchParams.keys()].some((key) => key !== 'sslmode')
) {
  throw new Error('Use npm run test:e2e to create an isolated PostgreSQL database first.');
}

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts', 'src/**/*.e2e-spec.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    maxWorkers: 1,
    sequence: { concurrent: false },
  },
});
