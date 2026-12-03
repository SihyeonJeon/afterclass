# Fetch proxy

A small proxy that fetches **one kind of URL**: an Internet Archive capture of a Trinket embed page,
`https://web.archive.org/web/<14 digits>id_/https://trinket.io/embed/...`. It adds the CORS headers
the archive does not send, so the app can retrieve a capture without the visitor saving the page by
hand. **The app does not need it.** Without a proxy the app uses the manual path (open the capture,
paste or drop the page source) and every feature works.

It is not deployed, and the published Afterclass site does not use it; it is kept as an optional component. Nothing in `app/` calls it unless `VITE_PROXY_URL` is set at
build time.

## What it does and refuses

| Request | Answer |
| --- | --- |
| `GET /?url=<capture URL>` where the URL passes `core/src/wayback-url.ts` `validate` | 200, the page text as `text/plain` |
| any other method except `OPTIONS` | 405 |
| `OPTIONS` | 204 with CORS headers |
| missing `url` | 400 |
| `url` the validator rejects (other host, other path shape, `http`, userinfo, port, dot segments, a timestamp that is not 14 digits, no `id_`, inner host not `trinket.io`) | 403, no request is made |
| more than 30 requests per minute from one client | 429 with `Retry-After: 60` |
| the archive answers 404 | 404 |
| the archive answers 5xx after the retries, is unreachable, or redirects somewhere the validator rejects | 502 |
| the page is larger than 2 MB (`Content-Length` or while reading) | 502 |

Other properties:

- **No open relay.** It sends a fixed header set (`User-Agent`, `Accept`) to the archive and forwards
  nothing from the caller: no body, no cookies, no `Authorization`. Redirects are followed by hand, at
  most 3 times, and only to URLs the validator also accepts.
- **Politeness.** At most 2 requests to the archive in flight per instance. 502, 503 and 504 retry twice with
  500 ms then 1 s waits. The `User-Agent` is `afterclass/0.1.0 (open-source recovery of archived Trinket embeds; +<CONTACT_URL>)`;
  the contact part appears only when `CONTACT_URL` is set.
- **Cache.** A 200 is cached for a day (`caches.default` on Workers, memory locally). Archived pages do not change.
  Errors are never cached.
- **Rate limit.** In memory per instance, so it is a best effort. A Worker runs in many isolates; for a hard
  limit add a Cloudflare rate limiting rule on the route.
- **CORS.** `Access-Control-Allow-Origin: *` unless `ALLOW_ORIGIN` names one site.

The logic is in `proxy/src/handler.ts` and takes `fetch`, the cache and the limiter as arguments, so the
tests in `tests/proxy/` run it without a platform.

## Run it locally

```
npm run proxy:local          # http://127.0.0.1:8787/?url=<capture URL>
PORT=9000 CONTACT_URL=https://example.org/your-project npm run proxy:local
```

Try it:

```
curl -i "http://127.0.0.1:8787/?url=https%3A%2F%2Fweb.archive.org%2Fweb%2F20250211183314id_%2Fhttps%3A%2F%2Ftrinket.io%2Fembed%2Fpython%2F003d561957"
curl -i "http://127.0.0.1:8787/?url=https%3A%2F%2Fexample.org%2F"      # 403
```

To point the app at it: `VITE_PROXY_URL=http://127.0.0.1:8787/ npm run dev`. The page's
`connect-src` then lists that origin as well (`app/csp.ts`).

## Deploy as a Cloudflare Worker

You need a Cloudflare account. The free plan is enough for light use. These steps have not been run
from this repository.

1. Install Wrangler where you run it: `npm install --global wrangler` (or use `npx wrangler`).
2. `npx wrangler login`
3. Edit `proxy/wrangler.toml`. Optionally set `CONTACT_URL` (a page about your project, no personal
   details) and `ALLOW_ORIGIN` (your Pages origin, for example `https://your-user.github.io`; this is
   an origin, so it has no path).
4. From the repository root: `npx wrangler deploy --config proxy/wrangler.toml`. Wrangler prints the
   Worker URL, for example `https://afterclass-proxy.<your-subdomain>.workers.dev`.
5. Check it: the `curl` lines above with that URL. A capture should answer 200 and an off-list URL 403.
6. Build the app with the proxy: `VITE_PROXY_URL=https://afterclass-proxy.<your-subdomain>.workers.dev/ npm run build`
   (the Pages workflow in this repository builds without it; you would add the variable to your own copy).
7. Optional: in the Cloudflare dashboard add a rate limiting rule for the Worker route, because the
   in-memory limit is per isolate.

To undo it: `npx wrangler delete --config proxy/wrangler.toml`, and build the app without `VITE_PROXY_URL`.
