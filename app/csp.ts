/**
 * Content-Security-Policy for app/index.html (build tooling only; not bundled into the app).
 * connect-src allows the app origin and the configured proxy origin, nothing else.
 */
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
  const connect = ["'self'", ...(origin ? [origin] : []), ...(dev ? ['ws:', 'http:'] : [])];
  const directives = [
    "default-src 'none'",
    "script-src 'self'",
    // Vite injects inline <style> tags in dev only; production uses linked files.
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    "img-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "frame-src 'self'",
    "font-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  return directives.join('; ');
}
