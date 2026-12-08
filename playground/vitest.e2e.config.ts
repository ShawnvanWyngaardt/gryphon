import { defineConfig } from 'vitest/config';

// The browser test (G4-12) runs on its own, after the playground build,
// so `npm test` needs no browser.
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
