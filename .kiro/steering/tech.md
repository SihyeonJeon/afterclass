# Tech

## Stack
- TypeScript (strict), Vite, Vitest, fast-check. Node 24. Keep dependencies few; justify each addition.
- Skulpt 1.2.0 as the first Python runtime (browser, includes turtle). Load it as a static asset; no CDN dependence at runtime if avoidable.
- Hosting: GitHub Pages (static). Licence: MIT.
- Constraints: no accounts, no tracking, no runtime LLM calls, no analytics.

## Commands
Scripts in `package.json` (package name `afterclass`):

- `npm install`
- `npm run dev`: Vite dev server
- `npm run build`: typecheck + Vite build to `dist/` (the published configuration: the proxy of `product.ts`)
- `npm run build:manual`: the same with no proxy (`VITE_PROXY_URL=none`); the offline browser checks use it
- `npm test`: Vitest, single run (includes fast-check properties)
- `npm run typecheck`: `tsc --noEmit`
- `npm run build:index`: build the capture index from the CDX API (slow, run by hand, output committed)
- `npm run test:e2e`: the single Playwright check (builds first; slow, separate from `npm test`)
- `npm run verify:runtime`, `npm run verify:app`: browser verification scripts
- `npm run screens`: screenshots to `docs/screens/`
- `npm run verify:deployed`: Recover all against the deployed proxy and the live archive (counts only)
- `npm run build:docs`: write `README.md` from `docs/README.template.md`

## Capture retrieval: pluggable adapter
Interface in core; the app picks an adapter at runtime.
- **Proxy adapter (deployed by the maintainer; the address is `PROXY_URL` in `core/src/product.ts`, and a build with `VITE_PROXY_URL=none` has no proxy):** a tiny fetch proxy for serverless deployment. It allows only URLs matching `https://web.archive.org/web/<14-digit-timestamp>id_/https://trinket.io/embed/...`. Reject everything else (other hosts, other path shapes, redirects off-host). Neither the CDX endpoint nor raw captures send CORS headers, so the browser cannot fetch them directly; the proxy adds them.
- **Manual adapter:** the visitor opens the capture in a new tab, then pastes or drops the saved page source. The app must be fully usable with this adapter alone on static hosting. It is the fallback when the proxy fails for a lesson.

## Extraction safety
- Parse the capture as text only. Never execute, `eval`, or inject archived HTML or scripts; never render it in the DOM or an iframe.
- Locate `trinketObject`, un-escape the HTML entities, `JSON.parse`, and validate the shape. Return a typed error for any failure.
- Run lesson code only inside a runner: the Skulpt runner for Python, or the sandboxed lesson frame for `html` (scripts allowed, opaque origin, no request unless each is allowed; `docs/html-lessons.md`). Never in the page's main context beyond what Skulpt requires.
- Do not use `innerHTML` with archived data.

## Fragment encoding
Lesson code is compressed into the URL fragment so the runner needs no server. Encoding must round-trip exactly for any Unicode input and be URL-safe. Pick one scheme (e.g. deflate + base64url) and record it in `docs/`. Enforce and report a length limit. The exact limit is unknown until tested.

## Tests
- fast-check property tests are required for: extraction (including escaping edge cases, junk input, truncated pages) and URL/fragment encoding (round-trip, URL safety, no throw on arbitrary input), plus embed-reference parsing from pasted text.
- Fixtures are lessons written for this project, wrapped in the same `trinketObject` page shape. Never commit real Trinket lessons.
- Test the proxy allow-list with accepted and rejected URLs.

## Internet Archive politeness (build scripts and proxy)
- Send a descriptive `User-Agent` naming the project and a contact URL. The contact URL is unknown; put it in config, not hard-coded.
- At most 2 concurrent requests.
- Retry HTTP 503 and 504 with exponential backoff and a retry cap.
- CDX is slow (15 to 70 s per query) and sometimes returns 503. Set long timeouts.
- Cache every response on disk; re-runs must not re-request cached pages.
- CDX query shape (a template): `https://web.archive.org/cdx/search/cdx?url=trinket.io/embed/python/&matchType=prefix&filter=statuscode:200&collapse=urlkey&fl=original,timestamp&page=N`. Run one query per recognized type segment, substituting `url=trinket.io/embed/<type>/` for each type (e.g. `python`, `python3`, `html`).
- Raw capture URL shape: `https://web.archive.org/web/<14-digit-timestamp>id_/<original-url>`
- The index holds ID, type, newest capture timestamp, original URL. No lesson content.
- The runtime app doesn't call the CDX endpoint. It uses the prebuilt index, loaded as small shards keyed by ID prefix. If the manifest or a needed shard fails to load, show "lookup unavailable" for the affected references only.
