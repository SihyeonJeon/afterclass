import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/app/**/*.test.ts',
      'tests/core/**/*.test.ts',
      'tests/proxy/**/*.test.ts',
      'tests/scripts/**/*.test.ts',
    ],
    exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**'],
    passWithNoTests: true,
  },
});
