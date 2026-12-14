import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: {
      NODE_ENV: 'test',
      DRY_RUN: 'true',
      WORKER_ENABLED: 'false',
      DATABASE_PATH: ':memory:',
      CLIENT_CONFIG_PATH: 'test/fixtures/client.json',
      ADMIN_API_KEY: 'test-administration-key-at-least-32-characters',
      LAUDUS_ENABLED: 'false',
      MERCADOLIBRE_ENABLED: 'false',
      PARIS_ENABLED: 'false',
      FALABELLA_ENABLED: 'false',
      RIPLEY_ENABLED: 'false',
    },
  },
});
