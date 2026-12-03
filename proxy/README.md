# Fetch proxy

A small proxy that fetches **one kind of URL**: an Internet Archive capture of a Trinket embed page,
`https://web.archive.org/web/<14 digits>id_/https://trinket.io/embed/...`. It adds the CORS headers
the archive does not send, so the app can retrieve a capture without the visitor saving the page by
hand. **The app does not need it.** Without a proxy the app uses the manual path (open the capture,
paste or drop the page source) and every feature works.

<!-- proxy:proxy-readme -->
No proxy is deployed for the published Afterclass site, and the site doesn't use one. Nothing in `app/` calls the proxy unless a proxy address is set at build time.
<!-- /proxy:proxy-readme -->

## What it does and refuses

| Request | Answer |
| --- | --- |
| `GET /?url=<capture URL>` where the URL passes `core/src/wayback-url.ts` `validate` | 200, the page text as `text/plain` |
| any other method except `OPTIONS` | 405 |
| `OPTIONS` | 204 with CORS headers |
| missing `url` | 400 |
| `url` the validator rejects (an archived image address `im_`, other host, other path shape, `http`, userinfo, port, dot segments, a timestamp that is not 14 digits, no `id_`, inner host not `trinket.io`) | 403, no request is made |
| a browser request whose `Origin` is not `ALLOW_ORIGIN` (when that is set) | 403, no request is made |
| more than 30 requests per minute from one client | 429 with `Retry-After: 60` |
| the archive answers 404 | 404 |
| the archive answers 5xx after the retries, is unreachable, or redirects somewhere the validator rejects | 502 |
| the page is larger than 2 MB (`Content-Length` or while reading) | 502 |

Other properties:

- **No open relay.** It sends a fixed header set (`User-Agent`, `Accept`) to the archive and forwards
  nothing from the caller: no body, no cookies, no `Authorization`. Redirects are followed by hand, at
  most 3 times, and only to URLs the validator also accepts.
- **Politeness, as numbers** (constants in `proxy/src/handler.ts` and `core/src/backoff.ts`, checked by
  `tests/proxy/reach.test.ts`). A client gets at most 30 accepted requests per minute. At most 2 requests to the
  archive are in flight per instance. One accepted request makes at most 3 attempts upstream (the first and 2
  retries after 502, 503 or 504, with 500 ms then 1 s waits), so one client can cause at most 90 upstream attempts
  per minute in the worst case, and only 30 when the archive answers. A cached capture makes none. The in-memory
  limit and the in-flight cap are per instance and the cache is per data centre, so the totals across all
  instances are not bounded by this code. For a hard limit add a Cloudflare rate limiting rule. The `User-Agent` is
  `afterclass/0.1.0 (open-source recovery of archived Trinket embeds; +<CONTACT_URL>)`; the contact part appears
  only when `CONTACT_URL` is set.
- **What it does not fetch.** Archived images. The Runner loads them with `<img>` straight from the archive after the
  visitor turns them on, so the proxy refuses an `im_` address like any other.
- **Cache.** A 200 is cached for a day (`caches.default` on Workers, memory locally). Archived pages do not change.
  Errors are never cached. Bodies are decoded (gzip) and capped at 2 MB after decoding.
- **CORS and `ALLOW_ORIGIN`.** `Access-Control-Allow-Origin: *` unless `ALLOW_ORIGIN` names one site. When it is
  set, a request whose `Origin` header names another site gets 403 before anything is fetched. This keeps other
  sites from using the proxy through their visitors' browsers. It is not authentication: a request without an
  `Origin` header (curl) is not affected, so the rate limit is what bounds it.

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

You need a Cloudflare account (the free plan is enough for light use). The repository holds no account
identifier and no secret: `wrangler login` or the environment variable `CLOUDFLARE_API_TOKEN` names the account.
**These steps have not been run from this repository.**

1. Clone the repository and run `npm ci` (the Worker imports `core/` and `fflate`).
2. `npx wrangler login`
3. Deploy, naming the one site that may call the proxy (your Pages origin, no path):

   ```
   npm run proxy:deploy -- --var ALLOW_ORIGIN:https://your-user.github.io --var CONTACT_URL:https://example.org/your-project
   ```

   `npm run proxy:deploy` is `npx --yes wrangler deploy --config proxy/wrangler.toml`. Both variables are optional;
   without `ALLOW_ORIGIN` any site may call the proxy. Wrangler prints the Worker address, for example
   `https://afterclass-proxy.<your-subdomain>.workers.dev`.
4. Check it with the `curl` lines above and that address: a capture should answer 200 and an off-list address 403.
5. In the GitHub repository open Settings, Secrets and variables, Actions, Variables, and add `PROXY_URL` with the
   Worker address. The workflow passes it to the build as `VITE_PROXY_URL` and stops with a message when the value
   is not an `https` address, or has credentials, a query or a fragment.
6. Set `PROXY_URL` in `core/src/product.ts` to the same address and run `npm run build:docs`, so that the documents
   say a proxy is configured. The documents follow that constant (`core/src/proxy-config.ts`), and the workflow stops
   when the variable and the constant differ.
7. Optional: in the Cloudflare dashboard add a rate limiting rule for the Worker route.

To undo it: delete the repository variable, set the constant back to `undefined`, run `npm run build:docs`, and
`npx wrangler delete --config proxy/wrangler.toml`. A build with no proxy address uses the manual step only.
