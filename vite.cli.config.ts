import { defineConfig } from 'vite';

// Builds the Node CLI (`pixio`) into one ES module. Dependencies such as
// wawoff2 stay external and are resolved from node_modules at run time.
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'cli/main.ts',
    outDir: 'dist-cli',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: 'pixio.mjs',
        banner: '#!/usr/bin/env node',
      },
    },
  },
});
