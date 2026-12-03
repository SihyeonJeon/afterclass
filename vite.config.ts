import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

// BASE_PATH lets GitHub Pages sub-path deploys work, e.g. BASE_PATH=/repo-name/
function normaliseBase(raw: string | undefined): string {
  if (!raw || raw === '/') return '/';
  let b = raw.startsWith('/') ? raw : `/${raw}`;
  if (!b.endsWith('/')) b += '/';
  return b;
}

export default defineConfig({
  root: here('./app'),
  base: normaliseBase(process.env.BASE_PATH),
  publicDir: here('./app/public'),
  build: {
    outDir: here('./dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: here('./app/index.html'),
        runner: here('./app/runner.html'),
      },
    },
  },
});
