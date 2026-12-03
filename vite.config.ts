import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { buildCsp, buildRunnerCsp } from './app/csp';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

// Default base is relative ('./') so the site works under any GitHub Pages sub-path.
// BASE_PATH can force an absolute base, e.g. BASE_PATH=/repo-name/
function normaliseBase(raw: string | undefined): string {
  if (!raw) return './';
  if (raw === '/') return '/';
  let b = raw.startsWith('/') ? raw : `/${raw}`;
  if (!b.endsWith('/')) b += '/';
  return b;
}

// Fills the CSP placeholders in app/index.html and app/runner.html.
function cspPlugin(): Plugin {
  let dev = false;
  return {
    name: 'embed-resurrection-csp',
    configResolved(config) {
      dev = config.command === 'serve';
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (html.includes('__RUNNER_CSP__')) return html.replace('__RUNNER_CSP__', buildRunnerCsp(dev));
        if (!html.includes('__CSP__')) return html;
        return html.replace('__CSP__', buildCsp(process.env.VITE_PROXY_URL, dev));
      },
    },
  };
}

export default defineConfig({
  plugins: [cspPlugin()],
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
