import { defineConfig } from 'vitest/config';
import base from './vitest.config';

// Tests that need the local backend running (backend/local/setup.ps1). Not part of `npm test`.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['e2e/**/*.e2e.ts'],
    testTimeout: 180_000,
    hookTimeout: 60_000,
  },
});
