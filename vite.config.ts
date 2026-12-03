import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { buildCsp, buildHtmlRunnerCsp, buildLessonFrameCsp, buildRunnerCsp } from './app/csp';
import { PRODUCT_NAME, PRODUCT_TAGLINE } from './core/src/product';
import { resolveProxyUrl } from './core/src/proxy-config';

// The proxy address, validated: a bad value stops the build here (core/src/proxy-config.ts).
const PROXY = resolveProxyUrl({ VITE_PROXY_URL: process.env.VITE_PROXY_URL });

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
    name: 'afterclass-csp',
    configResolved(config) {
      dev = config.command === 'serve';
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        // The product name and tagline come from core/src/product.ts, the one place they are set.
        const named = html.replaceAll('__PRODUCT_NAME__', PRODUCT_NAME).replaceAll('__PRODUCT_TAGLINE__', PRODUCT_TAGLINE);
        if (named.includes('__RUNNER_CSP__')) return named.replace('__RUNNER_CSP__', buildRunnerCsp(dev));
        if (named.includes('__HTML_RUNNER_CSP__')) return named.replace('__HTML_RUNNER_CSP__', buildHtmlRunnerCsp(dev));
        if (named.includes('__LESSON_FRAME_CSP__')) return named.replace('__LESSON_FRAME_CSP__', buildLessonFrameCsp());
        if (!named.includes('__CSP__')) return named;
        return named.replace('__CSP__', buildCsp(PROXY, dev));
      },
    },
  };
}

export default defineConfig({
  plugins: [cspPlugin()],
  define: { 'import.meta.env.VITE_PROXY_URL': JSON.stringify(PROXY ?? '') },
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
        'html-runner': here('./app/html-runner.html'),
        'lesson-frame': here('./app/lesson-frame.html'),
      },
    },
  },
});
