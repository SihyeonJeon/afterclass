/**
 * Cloudflare Worker entry. Deployment steps are in proxy/README.md.
 *
 * Bindings: `CONTACT_URL` (optional variable, put in the User-Agent), `ALLOW_ORIGIN` (optional,
 * the one site allowed to call the proxy; default `*`). The cache is the Worker's own
 * `caches.default`. The rate limit is per Worker instance, in memory.
 */

import { createHandler, createRateLimiter, type ProxyCache } from "./handler";

interface Env {
  CONTACT_URL?: string;
  ALLOW_ORIGIN?: string;
}

interface WorkerCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

const limiter = createRateLimiter();

function workerCache(): ProxyCache | undefined {
  const store = (globalThis as { caches?: { default?: WorkerCache } }).caches?.default;
  if (store === undefined) return undefined;
  return {
    get: (key) => store.match(new Request(key)),
    put: (key, response) => store.put(new Request(key), response),
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cache = workerCache();
    const handler = createHandler({
      fetch: (input, init) => fetch(input, init),
      ...(env.CONTACT_URL !== undefined ? { contactUrl: env.CONTACT_URL } : {}),
      ...(env.ALLOW_ORIGIN !== undefined ? { allowOrigin: env.ALLOW_ORIGIN } : {}),
      ...(cache !== undefined ? { cache } : {}),
      limiter,
      clientKey: request.headers.get("CF-Connecting-IP") ?? "unknown",
    });
    return handler(request);
  },
};
