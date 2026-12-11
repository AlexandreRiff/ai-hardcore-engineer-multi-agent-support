import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    projects: [
      { extends: true, test: { name: 'unit', include: ['src/**/*.spec.ts'] } },
      {
        extends: true,
        test: {
          name: 'e2e',
          include: ['test/e2e/**/*.e2e.ts'],
          fileParallelism: false,
          testTimeout: 30000,
          env: {
            DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://getnet:getnet@127.0.0.1:5432/getnet',
            DEBUG_RESPONSE: 'true',
          },
        },
      },
    ],
  },
});
