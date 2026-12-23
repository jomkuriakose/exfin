import { defineConfig } from 'vite';

/** Builds mcp/main.ts into one file, build/exfin-mcp.mjs, for AI apps on your own computer. */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'mcp/main.ts',
    outDir: 'build',
    emptyOutDir: false,
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'exfin-mcp.mjs', codeSplitting: false } },
  },
  ssr: { noExternal: true },
});
