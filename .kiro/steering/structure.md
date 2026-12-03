# Structure

Proposed layout. Nothing below exists yet except `.kiro/`. Keep to it; update this file if it changes.

```
.kiro/steering/        product.md, tech.md, structure.md
app/                   Vite web app (UI, runner, theme). Imports from core/ only.
  index.html
  src/
    main.ts            entry
    ui/                paste box, results list, status badges, provenance panel
    runner/            Skulpt wrapper, editor, output pane, turtle canvas
    adapters/          manual.ts (paste/drop), proxy.ts (fetch via proxy)
    theme/             CSS, tokens, reduced-motion rules
  runner.html          static runner page; hosts the sandboxed lesson iframe
  public/
    index/             prebuilt capture-location index, sharded by ID prefix
                       (manifest.json + one shard file per prefix; no lesson code)
    vendor/skulpt/     Skulpt 1.2.0 static assets (skulpt.min.js, skulpt-stdlib.js)
core/                  Pure TypeScript library. No DOM, no network, no Node-only APIs.
  src/
    parse-refs.ts      find embed URLs / bare IDs in pasted text
    extract.ts         trinketObject extraction from capture text (never executes it)
    fragment.ts        compress/encode and decode lesson code for URL fragment
    wayback-url.ts     build and validate capture URLs
    adapter.ts         CaptureAdapter interface and error types
    index-lookup.ts    index types and lookup
    backoff.ts         retry/backoff policy shared by proxy and scripts (pure)
    fidelity.ts        per-lesson-type fidelity classification
    batch.ts           per-reference status aggregation, summary text, report object
    types.ts
scripts/               Node build scripts
  build-index.ts       CDX crawl -> app/public/index/ (manifest + shards)
  ia-client.ts         polite client: User-Agent, 2 concurrent, backoff, disk cache
  .cache/              gitignored response cache
proxy/                 Serverless fetch proxy
  src/handler.ts       allow-list check + fetch + CORS headers
  src/allow.ts         URL allow-list (shared logic imports from core/wayback-url)
tests/
  core/                Vitest + fast-check properties and unit tests
  proxy/               allow-list tests
  scripts/             ia-client retry/concurrency tests (mocked network)
  fixtures/            original lessons, wrapped in trinketObject page shape
  e2e/                 one browser check (paste -> recover -> run -> replacement link)
docs/                  encoding scheme, adapter contract, index format, fidelity notes
.github/workflows/     CI (test) and Pages deploy
LICENSE                MIT
README.md
package.json, tsconfig.json, vite.config.ts, vitest.config.ts
```

## Rules
- Dependency direction: `app`, `proxy`, `scripts` -> `core`. `core` imports nothing from them.
- Parsing, encoding and URL validation live in `core/` so tests and the proxy share one implementation.
- Fixtures are written for this project. No real Trinket lessons anywhere in the repo, including the index shards.
- `scripts/.cache/` and any downloaded captures are gitignored.
