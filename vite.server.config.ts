import { defineConfig } from 'vite';

/** Builds server/start.ts into one file, build/server.mjs, for hosting ExFin yourself. */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'server/start.ts',
    outDir: 'build',
    emptyOutDir: false,
    target: 'node24',
    rollupOptions: { output: { entryFileNames: 'server.mjs' } },
  },
  ssr: { noExternal: true },
});
