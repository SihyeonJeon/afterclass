# Fetch proxy

A small proxy that fetches **one kind of URL**: an Internet Archive capture of a Trinket embed page,
`https://web.archive.org/web/<14 digits>id_/https://trinket.io/embed/...`. It adds the CORS headers
the archive omits, so the app can retrieve a capture without the visitor saving the page by
hand. The app works without it: with no proxy address, or when the proxy fails for a lesson, the app uses the
manual path (open the capture, paste or drop the page source), and every feature except "Recover all" still works.

<!-- proxy:proxy-readme -->
The published Afterclass site is built with the proxy at `https://afterclass-proxy.ops-a0b.workers.dev` and uses it. The manual step is the fallback and stays available for every lesson.
<!-- /proxy:proxy-readme -->

## What it does and refuses

This section and the next are written from `proxy/src/handler.ts`, `proxy/src/worker.ts`, `proxy/wrangler.toml`
and `core/src/wayback-url.ts`. Nothing below was measured on the deployed Worker unless it says "observed".

| Request | Answer |
| --- | --- |
| `GET /?url=<capture URL>` where the URL passes `core/src/wayback-url.ts` `validate` | 200, the page text as `text/plain` |
| any other method except `OPTIONS` | 405 |
| `OPTIONS` | 204 with CORS headers |
| missing `url` | 400 |
| `url` the validator rejects (an archived image address `im_`, other host, other path shape, `http`, userinfo, port, dot segments, a timestamp of another length, no `id_`, inner host not `trinket.io`) | 403, no request is made |
| a browser request whose `Origin` differs from `ALLOW_ORIGIN` (when that is set) | 403, no request is made |
| more than 30 requests per minute from one client | 429 with `Retry-After: 60` |
| the archive answers 404 | 404 |
| the archive answers 5xx after the retries, is unreachable, or redirects somewhere the validator rejects | 502 |
| the page is larger than 2 MB (`Content-Length` or while reading) | 502 |

Other properties:

- **No open relay.** It sends a fixed header set (`User-Agent`, `Accept`) to the archive and forwards
  nothing from the caller: no body, no cookies, no `Authorization`. Redirects are followed by hand, at
  most 3 times, and only to URLs the validator also accepts.
- **Politeness, as numbers** (constants in `proxy/src/handler.ts` and `core/src/backoff.ts`, checked by
  `tests/proxy/reach.test.ts`). A client gets at most 30 accepted requests per minute (`PROXY_RATE_LIMIT`). At most 2 requests to the
  archive are in flight per instance. One accepted request makes at most 3 attempts upstream (the first and 2
  retries after 502, 503 or 504, with 500 ms then 1 s waits), so one client can cause at most 90 upstream attempts
  per minute in the worst case, and only 30 when the archive answers. A cached capture makes none. The in-memory
  limit and the in-flight cap are per instance and the cache is per data centre, so the totals across all
  instances have no bound in this code. For a hard limit add a Cloudflare rate limiting rule. The `User-Agent` is
  `afterclass/0.1.0 (open-source recovery of archived Trinket embeds; +<CONTACT_URL>)`; the contact part appears
  only when `CONTACT_URL` is set.
- **What it refuses to fetch.** Archived images. The Runner loads them with `<img>` straight from the archive after the
  visitor turns them on, so the proxy refuses an `im_` address like any other.
- **Cache.** A 200 is cached for a day (`caches.default` on Workers, memory locally). Archived pages stay the same.
  Errors are never cached. Bodies are decoded (gzip) and capped at 2 MB after decoding.
- **CORS and `ALLOW_ORIGIN`.** `Access-Control-Allow-Origin: *` unless `ALLOW_ORIGIN` names one site. When it is
  set, a request whose `Origin` header names another site gets 403 before anything is fetched. This keeps other
  sites from using the proxy through their visitors' browsers. It gives no authentication: a request without an
  `Origin` header (curl) passes, so the rate limit is what bounds it.

## What it keeps about visitors

From the source:

- **No storage and no log in the code.** Neither `handler.ts` nor `worker.ts` writes to a database, a key-value
  store, a file or a log, and neither reads a cookie or sets one.
- **One thing about the caller is read: the address.** `worker.ts` passes the `CF-Connecting-IP` header to the rate
  limiter as the bucket name. The limiter keeps `{window start, count}` per address in a `Map` in the Worker
  instance's memory. An entry is dropped when its minute is over and the map holds more than 10,000 entries, or when
  the instance is recycled. A request with no such header shares one bucket.
- **The cache key is the capture address**, not anything about the caller. The cached value is the capture text.
- **What goes to the archive** is a fixed `User-Agent` (project name, version and `CONTACT_URL` if set) and
  `Accept`. The visitor's data stays out of that request.
- **What the code can't speak for.** Cloudflare runs the Worker and sees every request: its own logs, analytics and
  network error reports are outside this code. The responses include a `report-to` header from Cloudflare (observed
  on 3 December 2026). Anyone who needs a statement about those should read Cloudflare's terms, not this file.
- **Observed on 3 December 2026:** the deployed Worker answers with `Access-Control-Allow-Origin: *`, so it was
  deployed without `ALLOW_ORIGIN`. Any site's page may call it from a browser. The per-address limit is what bounds
  a caller, and a script with no `Origin` header is bounded by it in both cases.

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
The maintainer runs a Worker at the address in `core/src/product.ts`. This repository doesn't record which of these
steps were used for it (see the observation above about `ALLOW_ORIGIN`), and a run of them from a clean clone on
someone else's account hasn't been done.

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
5. In the GitHub repository open Settings, Secrets and variables, Actions, Variables, and add `VITE_PROXY_URL` with the
   Worker address. The workflow passes it to the build under the same name and stops with a message when the value
   is a value other than an `https` address, or has credentials, a query or a fragment.
6. Set `PROXY_URL` (the constant) in `core/src/product.ts` to the same address and run `npm run build:docs`, so that the documents
   say a proxy is configured. The documents follow that constant (`core/src/proxy-config.ts`), and the workflow stops
   when the variable and the constant differ.
7. Optional: in the Cloudflare dashboard add a rate limiting rule for the Worker route.

An empty `VITE_PROXY_URL` passes the workflow check and the build then uses the constant. To undo it: delete the
repository variable, set the constant back to `undefined`, run `npm run build:docs`, and
`npx wrangler delete --config proxy/wrangler.toml`. A build with no proxy address uses the manual step only.

## Checking the deployed Worker from this repository

`npm run verify:deployed` builds the app with the address in `core/src/product.ts`, pastes 14 embeds drawn from the
shipped index with a fixed seed, presses "Recover all" in headless Chromium, and prints how many were read, how
many failed, the time taken, and every request the page made outside its own origin with its status. It also sends
the Worker an address outside the archive and an archived-image address and prints the statuses. It prints counts
and statuses only and keeps no lesson text. It uses the live Worker and the live archive, so its numbers vary with
the archive's load; the README says what one run showed.
