/**
 * Content-Security-Policy for app/index.html (build tooling only; not bundled into the app).
 * connect-src allows the app origin, the configured proxy origin and https://archive.org (the
 * live check, Req 25), nothing else.
 */
import { LIVE_CHECK_ORIGIN } from '../core/src/live-check';

export function proxyOrigin(proxyUrl: string | undefined): string | undefined {
  const raw = proxyUrl?.trim();
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`VITE_PROXY_URL is not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`VITE_PROXY_URL must be an http(s) URL: ${raw}`);
  }
  return url.origin;
}

export function buildCsp(proxyUrl: string | undefined, dev = false): string {
  const origin = proxyOrigin(proxyUrl);
  const connect = ["'self'", LIVE_CHECK_ORIGIN, ...(origin ? [origin] : []), ...(dev ? ['ws:', 'http:'] : [])];
  const directives = [
    "default-src 'none'",
    "script-src 'self'",
    // Vite injects inline <style> tags in dev only; production uses linked files.
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    "img-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "frame-src 'self'",
    // Fonts are vendored (app/src/theme/fonts); no font host is allowed.
    "font-src 'self'",
    "media-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  return directives.join('; ');
}

/**
 * Content-Security-Policy for app/runner.html (the sandboxed lesson runner).
 *
 * `img-src` allows `web.archive.org` in addition to `'self'` and `data:`. That is the only new
 * origin. The policy is static: a meta tag cannot depend on the visitor's choice, so the
 * browser permits requests to web.archive.org images whether or not archived image mode is on.
 * The gate that sends no such request while the mode is off is application code in the Runner,
 * not this policy (docs/runtime-fidelity.md).
 *
 * 'unsafe-eval' is required by Skulpt, which compiles Python to JavaScript at run time.
 */
export const ARCHIVE_IMAGE_ORIGIN = 'https://web.archive.org';

/**
 * SHA-256 of the one inline `<style>` that Processing.js (`vendor/processing-sk/processing.min.js`)
 * appends to the page: an empty `@font-face` named PjsEmptyFont with a data-URI font. It is fixed
 * text, so the policy allows exactly that element by hash and keeps `'unsafe-inline'` out
 * (Req 33.2). The same element's font is a `data:` URI, hence `font-src data:` on this page. `tests/app/runner-csp.test.ts` recomputes the hash from the vendored file.
 */
export const PROCESSING_STYLE_HASH = "'sha256-OgHWgrEDA1Zrk5bCgBuprAKyEadcujLsRrlZqzGse80='";

export function buildRunnerCsp(dev = false): string {
  const directives = [
    "default-src 'none'",
    "script-src 'self' 'unsafe-eval'",
    dev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' ${PROCESSING_STYLE_HASH}`,
    `img-src 'self' data: ${ARCHIVE_IMAGE_ORIGIN}`,
    dev ? "connect-src 'self' ws: http:" : "connect-src 'none'",
    // Processing.js loads the empty data-URI font of the style element above, so the data: scheme
    // is allowed for fonts on this page only (Req 33.2).
    "font-src 'self' data:",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  return directives.join('; ');
}
