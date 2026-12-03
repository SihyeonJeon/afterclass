/**
 * Runs the proxy on this machine: `npm run proxy:local` (PORT, CONTACT_URL, ALLOW_ORIGIN are
 * read from the environment). It listens on 127.0.0.1 only and keeps captures in memory.
 */

import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createHandler, createRateLimiter, type ProxyCache } from "./handler";

export function memoryCache(maxEntries = 200): ProxyCache {
  const store = new Map<string, string>();
  return {
    async get(key) {
      const v = store.get(key);
      return v === undefined ? undefined : new Response(v);
    },
    async put(key, response) {
      store.set(key, await response.text());
      if (store.size > maxEntries) store.delete(store.keys().next().value as string);
    },
  };
}

export function startLocalProxy(port: number, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch) {
  const limiter = createRateLimiter();
  const cache = memoryCache();
  const server = createServer((req, res) => {
    const handler = createHandler({
      fetch: fetchImpl,
      cache,
      limiter,
      clientKey: req.socket.remoteAddress ?? "unknown",
      ...(env.CONTACT_URL !== undefined ? { contactUrl: env.CONTACT_URL } : {}),
      ...(env.ALLOW_ORIGIN !== undefined ? { allowOrigin: env.ALLOW_ORIGIN } : {}),
    });
    // Only the Origin header is passed on: the handler's one use of caller headers (ALLOW_ORIGIN).
    const origin = req.headers.origin;
    const request = new Request(`http://127.0.0.1:${port}${req.url ?? "/"}`, {
      method: req.method ?? "GET",
      ...(typeof origin === "string" ? { headers: { Origin: origin } } : {}),
    });
    void handler(request).then(async (response) => {
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  });
  server.listen(port, "127.0.0.1");
  return server;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? "8787");
  startLocalProxy(port);
  console.log(`Proxy listening on http://127.0.0.1:${port}/?url=<capture URL>`);
}
