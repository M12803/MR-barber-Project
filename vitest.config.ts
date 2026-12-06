import { defineConfig } from 'vitest/config';
import path from 'path';

// Tests run in plain Node: the storage engine falls back to its in-memory copy when there is no browser.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
