# Structure

Layout of the Afterclass repository. Keep to it; update this file if it changes.

```
.kiro/steering/        product.md, tech.md, structure.md
.kiro/agents/          fidelity-auditor.json, release-checker.json and prompts/ (custom agents; runs kept in docs/kiro/)
.kiro/settings/        mcp.json (Playwright MCP server, used to look at the built pages)
.kiro/hooks/, .kiro/specs/   hooks (repo-hooks.json, hook-runs.log) and the spec
app/                   Vite web app (UI, runner, theme). Imports from core/ only.
  index.html
  src/
    main.ts            entry
    config.ts          build-time config (proxy URL; unset in the submitted build)
    ui/                paste box, results list, status words, step lists (stages.ts), worksheet.ts (count, Recover all, block),
                       first-run.ts (the one-press real worksheet and its fallback; the strip, "Tilt the board" and "Run on both engines"), demonstration (demo.ts), lesson panel, how-it-came-back.ts (the two-stage card and the one-line strip), provenance, replacement,
                       long-lesson.ts (zip and one-page downloads for a lesson over the link limit)
    runner/            Skulpt wrapper, engine loader (stock + fork), editor, output pane,
                       turtle canvas, Sense HAT emulator (fork's surface: IMU, joystick, colour, rotation), Processing canvas, archived images,
                       html-runner-main.ts (the HTML runner), lesson-frame-main.ts (the lesson frame)
    adapters/          manual.ts (paste, drop, file chooser), proxy.ts (optional, fetch via proxy), demo.ts (bundled
                       demonstration capture and index), index-source.ts, live-check.ts
    theme/             CSS, tokens, fonts.css, fonts/ (vendored woff2 + OFL texts), reduced-motion rules
  runner.html          static runner page for python and python3; hosts the sandboxed lesson iframe
  html-runner.html     static runner page for type html: editor, Refresh, host and image controls, holds lesson-frame.html
  lesson-frame.html    the frame an archived web page runs in: applies its policy, checks it, then writes the page
  public/
    index/             prebuilt capture-location index, sharded by ID prefix
                       (manifest.json + one shard file per prefix; no lesson code)
    vendor/skulpt/     Skulpt 1.2.0 static assets (skulpt.min.js, skulpt-stdlib.js)
    vendor/skulpt-dist/ Trinket's Skulpt fork 0.11.1.34 (adopted for constructs only it runs)
    vendor/processing-sk/ processing.sk and Processing.js, used with the fork
    demo/              demonstration capture + one-entry demo index (copy of tests/fixtures/demo/)
core/                  Pure TypeScript library. No DOM, no network, no Node-only APIs.
  src/
    product.ts         product name, tagline, live URL, proxy address (the one place they are set)
    proxy-config.ts    proxy address check, the one fact the documents follow, the marked blocks
    rewrite.ts         find embed ranges in a pasted document, replace them, nothing else changes
    worksheet-sample.ts the 14 embed addresses of the first-run worksheet and their attribution (no lesson text)
    recovery-facts.ts  rows of the "How it came back" card (capture, engine and why, rules, runner, replacement size) and the four-step strip
    lesson-title.ts    the heading of a running lesson (a bare-number or empty title gets the lesson ID and the title as stored)
    worksheet.ts       Recover all queue (one in flight, pause, cancel), the block text
    sense-hat-api.ts   every public name of the fork's sense_hat package and what the emulator does
    ids.ts             Trinket ID shapes (10, 12 or 24 hex)
    demo.ts            demonstration constants and notice
    parse-refs.ts      find embed URLs / bare IDs in pasted text
    extract.ts         trinketObject extraction from capture text (never executes it)
    fragment.ts        compress/encode and decode lesson code for URL fragment
    wayback-url.ts     build and validate capture URLs
    adapter.ts         CaptureAdapter interface and error types
    index-lookup.ts    index types and lookup
    backoff.ts         retry/backoff policy shared by proxy and scripts (pure)
    user-agent.ts      User-Agent text shared by proxy and scripts (pure)
    index-build.ts     CDX row -> index entry rules, best capture per ID, shard text (pure)
    live-check.ts      availability API: URL, answer reading, outcomes (pure)
    fidelity.ts        per-lesson-type fidelity classification (classes: runs here, runs with notes, can't run here), html included
    html-lesson.ts     assembling a page of an html lesson (tokenizer, name rules, hosts, assets, links), the frame's policy
    frame-messages.ts  messages between html-runner.html and the lesson frame (pure validators)
    type-support.ts    what the app does with each of the nine types (runs, or read and offered as files only), per-type counts
    language-rules.ts  Trinket's language flags for type python (copied from wrapper.js) and their mapping onto each engine
    output-cap.ts      the capped tail of a program's output and the note about what was dropped
    asset-images.ts    the attempt rule for archived images (latest, lesson date, shutdown)
    identity.ts        check of a pasted page's shortCode / id against the selected embed
    saved-page.ts      read saved .html, .mhtml and .webarchive files as text (never executes anything)
    capture-input.ts   platform keys, which wrong input was brought and what to do, toolbar version note
    handoff.ts         the desktop bookmark: its code and the reader of the #capture= fragment
    batch.ts           per-reference status aggregation, "read from a capture" summary, report object
    types.ts
scripts/               Node build scripts
  hooks/               Kiro hook commands (capture-rule, guard-capture, after-shell, tree-watch, guard-staged, test-on-save, typecheck-on-stop)
  install-git-hook.ts  installs the pre-commit capture check (npm run prepare)
  config.ts            contact URL (env or gitignored file), User-Agent
  build-standalone.ts  after vite build: writes dist/standalone/template.html (the runner, both engines and one lesson placeholder in one file)
  standalone-parts.ts  the page policy and the fork script list, importable by tests
  check-proxy-url.ts   workflow check of the VITE_PROXY_URL variable (https, no credentials, agrees with product.ts; empty means the constant)
  build-index.ts       CDX crawl -> app/public/index/ (manifest + shards)
  ia-client.ts         polite client: User-Agent, 2 concurrent, backoff, disk cache
  .cache/              gitignored response cache
proxy/                 Optional serverless fetch proxy (not deployed; the app works without it)
  src/handler.ts       allow-list check + fetch + cache + rate limit + CORS headers
  src/worker.ts        Cloudflare Worker entry; src/local.ts runs it locally
  wrangler.toml, README.md   deployment steps
  src/allow.ts         URL allow-list (shared logic imports from core/wayback-url)
tests/
  core/                Vitest + fast-check properties and unit tests
  app/                 Vitest tests of the UI and the Runner modules; wording.test.ts enforces the wording rules (wording-rules.ts) on the documents (proxy/README.md included) and the UI strings
  proxy/               allow-list tests
  scripts/             ia-client retry/concurrency tests (mocked network)
  fixtures/            original lessons, wrapped in trinketObject page shape (types.ts: html shapes and the six files-only types)
                       (index/: sample index for the fixture IDs, used by the e2e server only)
                       (runtime/: the Fidelity_Fixtures for the engine measurement)
  e2e/                 browser checks: recover.spec.ts (the single Playwright check, npm run test:e2e),
                       archive-image-checks.ts (archive intercepted: image rule, progress, stall question, policy, gutter),
                       archive-timing.ts (probe page against the real archive: image load times; run by hand, not in CI),
                       verify-types.ts (html lessons: requests with opt-ins off and on, refusal, self-navigation; the six files-only types),
                       audit-lesson.ts (evidence for the fidelity auditor agent), judge-path.ts (for the release checker agent),
                       verify-board.ts (board beside the code at 1280x800 and 390x844, Sense HAT controls; npm run verify:board),
                       verify-worksheet.ts (Recover all through proxy/src/local.ts with a fixture archive; npm run verify:worksheet),
                       verify-deployed-proxy.ts (Recover all against the deployed Worker and the live archive, 14 indexed embeds, counts only; npm run verify:deployed),
                       verify-first-run.ts (words in the first viewport, actions, seconds to a running recovered lesson, the orientation lesson, the fallback; npm run verify:first-run; --legacy --dist measures an older build),
                       open-paste.ts (opens the paste box behind "Paste your own embeds" for the other browser checks),
                       verify-published.ts (opens the published address: loads, names the proxy, no outside request, no console error; npm run verify:published),
                       screenshots.ts (docs/screens/), serve-dist.ts, verify-app.ts (paste -> recover -> run -> replacement link; --manual: every input kind, wrong inputs, keys per platform, the bookmark),
                       verify-app.ts --runtime (engine table, Runner rows, regression checks)
docs/                  html-lessons.md (the html runner and its security position), submission.md (Devpost text), kiro-usage.md (how Kiro was used), kiro/ (real outputs of the agents and the MCP session), README.template.md, screens/, encoding scheme, adapter contract, index format, index-build totals, fidelity notes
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
