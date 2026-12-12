import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any static host path (e.g. GitHub Pages project sites).
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    // The lazily loaded WOFF2 encoder (WebAssembly inlined in JS) is ~930 kB on its own.
    chunkSizeWarningLimit: 1000,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
