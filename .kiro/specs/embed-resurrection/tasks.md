# Implementation Plan: Embed Resurrection

## Overview

The implementation language is TypeScript (strict), as used in the design. Work proceeds in dependency order: scaffolding, then the pure `core/` library with each module's property tests directly after it, then fixtures, the Skulpt runner, adapters, the app UI, the Node scripts, the proxy, docs, CI and one end-to-end check.

Conventions for every task:
- Property tests use fast-check and carry a comment `Feature: embed-resurrection, Property N: <title>` above the `fc.assert` call. Use `numRuns: 100` by default and `numRuns: 500` for the parser and allow-list properties.
- Test sub-tasks are marked optional with `*`. Core implementation sub-tasks are never optional.
- Never commit real Trinket lessons. Fixtures are written for this project.
- `core/` has no DOM, no network and no Node-only APIs.
- Archived data is never passed to `innerHTML`, `eval`, `Function` or an iframe `src`.

## Tasks

- [x] 1. Scaffold the repository
  - [x] 1.1 Create `package.json`, `tsconfig.json`, `.gitignore` and `LICENSE`
    - `package.json` scripts: `dev`, `build` (typecheck then Vite build to `dist/`), `test` (`vitest --run`), `typecheck` (`tsc --noEmit`), `build:index` (runs `scripts/build-index.ts`), `test:e2e`
    - devDependencies: `typescript`, `vite`, `vitest`, `fast-check`, `tsx` (to run Node scripts), `@playwright/test` (only for the single e2e check); runtime dependency: `fflate` only. Record a one-line justification for each in the README later (task 17.1)
    - `tsconfig.json` with `strict: true` and path coverage for `app/`, `core/`, `scripts/`, `proxy/`, `tests/`
    - `.gitignore` lists `node_modules/`, `dist/`, `scripts/.cache/`, downloaded captures and Playwright output
    - `LICENSE` holds the MIT text
    - _Requirements: 15.1, 15.2, 11.10, 14.6_

  - [x] 1.2 Create `vite.config.ts` and `vitest.config.ts`
    - Vite builds two HTML entries: `app/index.html` and `app/runner.html`, with `app/public/` copied as static files, output to `dist/`
    - Set the Vite `base` from an environment variable so GitHub Pages sub-path deploys work
    - Vitest runs `tests/core`, `tests/proxy`, `tests/scripts` and excludes `tests/e2e`
    - _Requirements: 15.2, 15.3_

- [x] 2. Define shared core types and limits
  - [x] 2.1 Create `core/src/types.ts` and `core/src/limits.ts`
    - Types from the design: `TypeSegment`, `EmbedReference`, `ReferenceStatus`, `IndexEntry`, `LookupResult`, `LessonFile`, `Lesson`, `ExtractionError`, `ExtractionResult`
    - `limits.ts` exports `MANUAL_DROP_MAX_BYTES` (5 MB), `RUNNER_STOP_TIMEOUT_MS` (2000), `CDX_REQUEST_TIMEOUT_MS` (120000) and a `RECOGNIZED_TYPE_SEGMENTS` list
    - _Requirements: 1.8, 3.5, 5.4, 11.6_

- [x] 3. Implement Wayback URL building and validation
  - [x] 3.1 Create `core/src/wayback-url.ts`
    - `build(timestamp, originalUrl)` returns `https://web.archive.org/web/<14-digit-timestamp>id_/<original-url>`
    - `validate(url)` accepts only `https` scheme, host exactly `web.archive.org`, path `/web/<14 digits>id_/https://trinket.io/embed/...`, no userinfo and no port. It returns a result value and never throws
    - _Requirements: 3.9, 12.1, 12.3, 12.4, 12.7, 12.10_

  - [x]* 3.2 Write property test for Wayback URL build and validate
    - **Property 8: Wayback URL build/validate round trip**
    - **Validates: Requirements 3.9, 12.1, 12.3, 12.4**
    - File: `tests/core/wayback-url.property.test.ts`

- [x] 4. Implement the reference parser
  - [x] 4.1 Create `core/src/parse-refs.ts`
    - `parseReferences(text)` handles full URLs with `http`/`https`, query and fragment, iframe and Markdown wrapping, bare 10 or 12 hex IDs with strict boundary checks, unrecognized type segments (kept with `rawTypeSegment`), de-duplication by type and ID pair with `occurrenceCount`, and first-appearance order
    - `formatReferences(refs)` produces text that `parseReferences` parses back to an equivalent list
    - Never throws
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12_

  - [x]* 4.2 Write property test for the reference round trip
    - **Property 1: Embed reference round trip**
    - **Validates: Requirements 1.5, 1.13**
    - File: `tests/core/parse-refs.property.test.ts`

  - [x]* 4.3 Write property test for finding every inserted reference and inventing none
    - **Property 2: Reference parser finds every embedded reference and invents none**
    - **Validates: Requirements 1.1, 1.4, 1.7, 1.9, 1.11**

  - [x]* 4.4 Write property test for URL variations collapsing to the same reference
    - **Property 3: URL variations collapse to the same reference**
    - **Validates: Requirements 1.2, 1.3, 1.7**

  - [x]* 4.5 Write property test for duplicate counting
    - **Property 4: Duplicate references are counted, not multiplied**
    - **Validates: Requirements 1.5, 1.6**

  - [x]* 4.6 Write property test that the parser never throws
    - **Property 5: Reference parser never throws**
    - **Validates: Requirements 1.10, 1.12**

- [x] 5. Implement lesson extraction
  - [x] 5.1 Create `core/src/extract.ts`
    - `extractLesson(text)`: find `trinketObject =`, scan the balanced JSON object that follows (unescaped, plain JSON) while tracking string literals and escapes, `JSON.parse`, validate `code`/`lang`/`name`/`lastUpdated`/`assets`, decide code variant B (entity-decoded JSON array of files, strict) else A (plain text, untouched), return `Lesson` or a typed `ExtractionError` (`no-lesson-object`, `malformed-json`, `invalid-shape` with `field`, `truncated-input`)
    - Text only: no `eval`, no `Function`, no DOM
    - `wrapLessonInCapturePage(lesson, provenance, options)` test helper that writes the observed page layout (unescaped JSON object in a `<script>`, trailing assignments, both code variants) with `"__fixture": true` in the object. Revised after a check against real captures; see `docs/pbt-findings.md`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.9, 4.10, 4.11, 4.12, 4.13, 14.1_

  - [x]* 5.2 Write property test that the extractor never throws
    - **Property 9: Extractor never throws**
    - **Validates: Requirements 4.13**
    - File: `tests/core/extract.property.test.ts`

  - [x]* 5.3 Write property test for the extraction round trip
    - **Property 10: Extraction round trip**
    - **Validates: Requirements 4.1, 4.2, 4.9, 4.10, 4.11, 4.12, 4.14**
    - Generators cover both code variants in the observed layout (entity-like text, quotes, backslashes, braces, semicolons, `</script>`-like text escaped as JSON would be, non-ASCII). Also Property 20 (plain-text code is never entity-decoded) and `tests/core/extract.regression.test.ts`

  - [x]* 5.4 Write property test for truncation
    - **Property 11: Truncation always produces an error, never a false success**
    - **Validates: Requirements 4.7, 4.15**

  - [x]* 5.5 Write property test for missing marker and malformed JSON
    - **Property 12: Missing marker and malformed JSON are classified correctly**
    - **Validates: Requirements 4.4, 4.5**

- [x] 6. Implement the fragment codec
  - [x] 6.1 Create `core/src/fragment.ts`
    - `FragmentPayload` with files, name, language, lastUpdated, captureTimestamp, originalUrl
    - `encodeFragment`: normalize lone surrogates to U+FFFD, JSON, UTF-8, `fflate` raw deflate, base64url without padding, prefixed with version character `'1'`
    - `decodeFragment` returns `{ok, payload}` or a typed `FragmentDecodeError` (`bad-version`, `bad-base64url`, `inflate-failed`, `bad-json`, `invalid-shape`) and never throws
    - Export `FRAGMENT_LENGTH_LIMIT` with the design's provisional value 8000, to be replaced in task 6.5
    - _Requirements: 7.1, 7.6, 7.7, 7.10, 7.12, 7.13, 8.6_

  - [x]* 6.2 Write property test for the fragment round trip
    - **Property 13: Fragment round trip for well-formed Unicode payloads**
    - **Validates: Requirements 7.11, 8.6**
    - File: `tests/core/fragment.property.test.ts`

  - [x]* 6.3 Write property test for URL-safe output
    - **Property 14: Encoded fragment is always URL-safe**
    - **Validates: Requirements 7.7**

  - [x]* 6.4 Write property test for no-throw encode and decode
    - **Property 15: Encoder never throws; decoder never throws and always returns a typed result**
    - **Validates: Requirements 7.10, 7.12, 7.13**

  - [x] 6.5 Measure encoded lengths and set the fragment length limit
    - Add `tests/core/fragment.measure.test.ts` that encodes representative lessons written in the test itself (small single file, several files, a large many-file worst case, each with provenance fields) and prints the encoded lengths
    - Write the measured lengths, the chosen `FRAGMENT_LENGTH_LIMIT` and the reasoning to `docs/fragment-encoding.md`, together with the scheme (version character, deflate, base64url, provenance inside the payload). State clearly which browser address-bar ceilings were measured and which come from published figures and are unverified
    - Update `FRAGMENT_LENGTH_LIMIT` in `core/src/fragment.ts` from the measurement. Assert in the test that the constant is not larger than the documented value
    - _Requirements: 7.6, 7.8, 7.9, 8.6_

- [x] 7. Implement the capture adapter interface and index lookup
  - [x] 7.1 Create `core/src/adapter.ts`
    - `CaptureFetchError`, `CaptureResult` and the `CaptureAdapter` interface (`kind`, `fetchCapture(entry)`). Types only, no DOM and no network
    - _Requirements: 3.11_

  - [x] 7.2 Create `core/src/index-lookup.ts`
    - `IndexManifest`, `IndexSource`, `ShardLoadResult`, `resolveReferences(refs, source)`
    - Shard key is the first 2 hex characters of the ID; load the manifest once and only the shards needed; manifest failure marks all references `lookup unavailable`; a shard failure marks only references with that prefix; independent shard loads
    - Use the entry's type when the reference type is unspecified; a type mismatch gives `not captured`; `recoverable` only when an entry exists
    - Export a shard-tuple decoder `[id, type, timestamp, originalUrl]` to `IndexEntry` shared with the index builder
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.10, 2.11, 2.12_

  - [x]* 7.3 Write property test for status assignment
    - **Property 6: Index lookup assigns exactly one status, and it is the right one**
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.6, 2.7, 2.12**
    - File: `tests/core/index-lookup.property.test.ts`, using an in-memory fake `IndexSource`

  - [x]* 7.4 Write property test for shard failure isolation
    - **Property 7: Shard failure isolation**
    - **Validates: Requirements 2.4, 2.5**

- [x] 8. Implement fidelity classification and batch aggregation
  - [x] 8.1 Create `core/src/fidelity.ts`
    - `classifyFidelity(type)` returns the note text and whether Run is offered: `python` (ran on Skulpt originally, fidelity not verified until run), `python3` (server-side originally, fidelity in the browser unknown), all other types (unsupported, read-only files, no Run)
    - `scanImports(code)` best-effort import scan and `missingSkulptModules(modules)` against a documented list of modules Skulpt 1.2.0 does not provide
    - Copy never uses "recovered", "revived" or "restored" for a lesson that was not extracted, and never claims output matches Trinket
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_

  - [x]* 8.2 Write unit tests for fidelity classification
    - Check the note text for `python`, `python3` and each unsupported type, the import scan, and the banned-word rule
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.7, 6.8_

  - [x] 8.3 Create `core/src/batch.ts`
    - `BatchRow`, `BatchReport`, `buildBatchReport(rows)`, `summarize(x, y)` giving "X of Y revived"
    - Rows hold metadata and the replacement URL only, never lesson file content
    - Per-row extraction state includes `awaiting-capture` and a per-row error that does not block other rows
    - _Requirements: 9.1, 9.2, 9.3, 9.5, 9.6, 9.7, 9.8, 9.9_

  - [x]* 8.4 Write property test for batch count consistency
    - **Property 17: Batch status counts are consistent**
    - **Validates: Requirements 9.2, 9.8, 9.9**
    - File: `tests/core/batch.property.test.ts`

  - [x]* 8.5 Write property test for the batch report round trip
    - **Property 18: Batch report round trip**
    - **Validates: Requirements 9.10**

  - [x]* 8.6 Write property test that one failing capture does not block a batch
    - **Property 19: One failing capture does not block the rest of a batch**
    - **Validates: Requirements 9.6**

- [x] 9. Checkpoint - core library
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. Create fixtures and the repository scan
  - [x] 10.1 Write original fixture lessons and capture pages
    - Under `tests/fixtures/`: a small `print` lesson, a multi-file lesson, a `turtle` lesson, a lesson using `input()`, a `python3`-typed lesson, a lesson with entities, quotes, backslashes and non-ASCII text, and a truncated page and a no-marker page for error cases
    - Each capture page uses the observed `trinketObject` page layout produced by `wrapLessonInCapturePage` and contains `"__fixture": true`. All lesson text is written for this project
    - A small matching sample `app/public/index/manifest.json` and shard files whose entries point at the fixture IDs, for the e2e check. Locations only
    - _Requirements: 14.1, 14.2_

  - [x] 10.2 Write the repository scan test `tests/core/fixture-marker.test.ts`
    - Scan every file under `tests/fixtures/` and `app/public/index/` for `trinketObject`; parse each match and fail if `__fixture` is not `true`; fail if any index shard holds fields beyond the four-tuple
    - _Requirements: 14.2, 14.5_

  - [x]* 10.3 Write unit tests that extract each fixture
    - Success cases return the expected lesson; the truncated and no-marker pages return `truncated-input` and `no-lesson-object`
    - _Requirements: 4.4, 4.7, 4.9, 4.10_

- [x] 11. Build the Skulpt runner
  - [x] 11.1 Add Skulpt 1.2.0 static assets
    - Place `skulpt.min.js` and `skulpt-stdlib.js` in `app/public/vendor/skulpt/` with its licence file and a note of the source and version. No CDN reference anywhere
    - _Requirements: 5.11_

  - [x] 11.2 Create `app/src/runner/skulpt-wrapper.ts`
    - Configure Skulpt: `output` appends text to the output pane via text assignment, `read` for the stdlib, `inputfun` that shows an in-page prompt and resolves with the entered text, `Sk.TurtleGraphics.target` set to the canvas
    - `runProgram(files, mainFile)` clears previous output and returns a typed result; errors map to `{type, message, file, line}` from the innermost traceback frame of the lesson file
    - On an import error, add the runtime-origin statement and name the module
    - _Requirements: 5.2, 5.5, 5.6, 5.7, 5.9, 6.5, 6.6_

  - [x] 11.3 Create `app/src/runner/editor.ts`
    - A dependency-free editor: one labelled `<textarea>` per file with a file-name tab list, line-number gutter, `markLine(file, line)` and focus-to-line. Read-only mode for unsupported types
    - All values assigned as text
    - _Requirements: 5.1, 5.8, 6.4, 13.7_

  - [x] 11.4 Create `app/runner.html` and `app/src/runner/runner-main.ts`
    - Page layout with editor, Run and Stop controls, running-state text, output pane, turtle canvas, provenance and fidelity areas, and a live region
    - On load, read `location.hash`, call `decodeFragment`; on failure show "this link is damaged" and run nothing; on success load files without any network request for lesson data
    - Show "archived copy by its original author", the capture date and a Wayback link built with `wayback-url.build`
    - Show the fidelity note from `classifyFidelity`; hide Run for unsupported types
    - Listen for `postMessage` from the host page for run, stop and load commands and post status back
    - Keyboard operable controls, visible focus, accessible names
    - _Requirements: 5.1, 5.2, 5.3, 5.12, 6.4, 7.2, 7.10, 8.5, 13.1, 13.2, 13.6, 13.7_

  - [x] 11.5 Create the host-side sandbox in `app/src/runner/host.ts`
    - Creates the `<iframe sandbox="allow-scripts">` (no `allow-same-origin`) pointing at `runner.html` and sends the lesson to it via `postMessage`
    - Stop reloads the iframe and reports "stopped" within `RUNNER_STOP_TIMEOUT_MS`
    - Validates the message origin and shape of every message received
    - _Requirements: 5.3, 5.4, 5.10_

  - [x]* 11.6 Write unit tests for the pure runner logic
    - Traceback-to-`{type, message, file, line}` mapping, the postMessage shape validator and the import-error wording, with Skulpt exceptions mocked as plain objects
    - _Requirements: 5.7, 6.6_

- [x] 12. Implement app adapters
  - [x] 12.1 Create `app/src/adapters/manual.ts`
    - Implements `CaptureAdapter` with `kind: "manual"`. Offers the Wayback link for the entry, a paste area and a drop target; reads dropped files as text only; rejects files above `MANUAL_DROP_MAX_BYTES` and reports the limit
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.10_

  - [x] 12.2 Create `app/src/adapters/proxy.ts`
    - Implements `CaptureAdapter` with `kind: "proxy"`; requests the URL from `wayback-url.build` through the configured proxy URL; wraps `fetch` and converts thrown errors, timeouts and non-200 responses into `CaptureFetchError`. Available only when a proxy URL is configured
    - _Requirements: 3.6, 3.7, 3.8_

  - [x] 12.3 Create `app/src/adapters/index-source.ts`
    - `IndexSource` implementation that fetches `index/manifest.json` and `index/<prefix>.json` from the app's own origin, validates JSON shape, and returns `{ok: false}` on any failure. Never calls the CDX endpoint
    - _Requirements: 2.4, 2.5, 2.10_

  - [x]* 12.4 Write unit tests for the adapters
    - Mock `fetch` and `FileReader`: proxy success, failure and timeout; manual size rejection; index-source manifest and shard failure
    - _Requirements: 3.5, 3.8, 2.4, 2.5_

- [x] 13. Build the app UI
  - [x] 13.1 Create the shell and theme
    - `app/index.html`, `app/src/theme/` tokens and CSS, with a `<meta>` Content-Security-Policy that limits `connect-src` to the app origin and the configured proxy
    - Haunted styling only in the header and in empty and failure states; plain styling in the paste area, results, runner and provenance panel
    - Contrast of at least 4.5:1 for body text and 3:1 for large text and control borders; visible focus style; `prefers-reduced-motion: reduce` removes all animation
    - An `aria-live` region helper `announce(text)` in `app/src/ui/live-region.ts`
    - _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6, 15.6, 15.7_

  - [x] 13.2 Create the paste box and results list, and `main.ts`
    - `app/src/ui/paste.ts` and `app/src/ui/results.ts`: parse pasted text, resolve with `resolveReferences` and the index source, list each reference with type, ID, occurrence count and a status badge that shows the status as text
    - `not captured` shows a plain statement that no archived copy was found and the lesson cannot be recovered by the app. `lookup unavailable` states the cause and the next action
    - All values assigned with `textContent`; accessible names on every control; announce status changes
    - _Requirements: 1.1, 2.1, 2.8, 2.9, 9.1, 13.1, 13.6, 13.7, 13.8, 13.9_

  - [x] 13.3 Create the lesson workflow panel
    - `app/src/ui/lesson.ts`: for a `recoverable` reference show the capture link and the active adapter (Manual by default, Proxy when configured, with fallback to Manual on failure); pass pasted or dropped text to `extractLesson`; on error show the kind in words and offer another capture; on success mount the sandboxed runner via `host.ts`, show the fidelity note and the provenance panel (capture date from the 14-digit timestamp, or "capture date unknown"; Wayback link; "archived copy by its original author"; last-updated time when present)
    - Per-reference state keeps other references usable while one awaits a capture or fails
    - _Requirements: 3.2, 3.3, 3.8, 4.8, 6.1, 8.1, 8.2, 8.3, 8.4, 8.7, 9.5, 9.6, 13.8_

  - [x] 13.4 Create the replacement panel
    - `app/src/ui/replacement.ts`: build the `FragmentPayload` with provenance, `encodeFragment`, the Replacement_URL to `runner.html`, and the iframe snippet with a `title` naming the lesson. Show encoded length and `FRAGMENT_LENGTH_LIMIT`; over the limit, report both numbers and do not offer the URL as a working replacement
    - Copy buttons use the Clipboard API with a confirmation as text and announced; when unavailable, show the text selected in a field
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.8, 7.9, 13.6_

  - [x] 13.5 Create the batch summary and report download
    - `app/src/ui/batch.ts`: summary "X of Y revived" from `buildBatchReport`, per-row table, and a download control that saves the report as JSON with no lesson file content
    - _Requirements: 9.2, 9.3, 9.4, 9.7_

  - [x]* 13.6 Write UI unit tests
    - jsdom or a small DOM stub: status text rendered for each status, `not captured` copy, clipboard success and fallback, over-limit refusal, and a source scan that fails if `innerHTML`, `outerHTML` or `insertAdjacentHTML` appears under `app/src/`
    - _Requirements: 2.8, 2.9, 7.4, 7.5, 7.8, 13.9_

- [x] 14. Checkpoint - app and runner
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 15. Implement the Node scripts
  - [ ] 15.1 Create `core/src/backoff.ts`, `scripts/config.ts` and `scripts/ia-client.ts`
    - `core/src/backoff.ts`: pure exponential delay function and retry cap constants, shared by the script and the proxy. Add it to the layout list in `.kiro/steering/structure.md`
    - `config.ts` reads the contact URL from an environment variable or a gitignored config file; no URL is hard-coded
    - `ia-client.ts`: `User-Agent` naming the project plus the contact URL; stop before any request if the contact URL is missing; at most 2 requests in flight (shared across all callers); retry 503 and 504 with backoff up to the cap, then report URL and last status; CDX timeout of at least `CDX_REQUEST_TIMEOUT_MS`; disk cache under `scripts/.cache/` keyed by request URL, returning cached responses without a request
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_

  - [ ]* 15.2 Write tests for the IA client with mocked network
    - Header content, missing contact URL, concurrency never above 2, retry then give-up, cache hit sends no request, and a property test that the backoff delay never decreases across attempts and respects the cap
    - File: `tests/scripts/ia-client.test.ts`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.7, 11.8_

  - [ ] 15.3 Create `scripts/build-index.ts`
    - For each recognized type segment, query `url=trinket.io/embed/<type>/` with `matchType=prefix`, `filter=statuscode:200`, `collapse=urlkey`, `fl=original,timestamp` and increasing `page` until a page has no rows, through the shared client
    - Parse rows with `core` helpers; skip malformed URLs and non-14-digit timestamps and log the skipped count; keep the newest timestamp per ID; write `manifest.json` (shard prefixes, entry count, build date) and one shard per 2-hex prefix as sorted 4-tuples to `app/public/index/`; deterministic output; no lesson content
    - Separate the pure row-to-shards logic from the I/O so it can be tested
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_

  - [ ]* 15.4 Write tests for the index builder logic
    - Property test that the newest capture per ID is kept, a determinism test (same rows give identical bytes), and a round-trip test that every written entry is found by `resolveReferences` using its own ID
    - File: `tests/scripts/build-index.test.ts`
    - _Requirements: 10.5, 10.8, 10.9_

- [ ] 16. Implement the fetch proxy
  - [ ] 16.1 Create `proxy/src/allow.ts`
    - Thin wrapper over `core/wayback-url.validate`; no separate URL logic
    - _Requirements: 12.1, 12.7, 12.10_

  - [ ]* 16.2 Write property test for the allow-list
    - **Property 16: Allow-list accepts exactly the capture URL shape**
    - **Validates: Requirements 12.1, 12.2, 12.3, 12.4, 12.9, 12.10**
    - File: `tests/proxy/allow.property.test.ts`, with fixed accepted and rejected examples alongside

  - [ ] 16.3 Create `proxy/src/handler.ts`
    - Accept GET and OPTIONS only (405 otherwise); reject non-allow-listed URLs with 403 before any fetch; fetch with redirect handling set to manual and return 502 when the upstream redirects to a URL the allow-list rejects; add CORS headers to every response; send the shared `User-Agent`, cap upstream requests at 2 in flight, and retry 503 and 504 using `core/backoff`
    - Take the request URL, contact URL and fetch function as parameters so the handler is testable without a platform
    - _Requirements: 11.9, 12.2, 12.3, 12.4, 12.5, 12.6, 12.8_

  - [ ]* 16.4 Write unit tests for the handler
    - Mocked `fetch`: 403 for rejected URLs with no upstream call, 405 for other methods, 502 on off-allow-list redirect, CORS headers present, `User-Agent` sent, retry on 503
    - File: `tests/proxy/handler.test.ts`
    - _Requirements: 11.9, 12.2, 12.5, 12.6, 12.8_

- [ ] 17. Write the required documentation
  - [ ] 17.1 Write `docs/` files and `README.md`
    - `docs/adapter-contract.md`, `docs/index-format.md` (manifest, 2-hex shards, tuple layout, per-type CDX queries), `docs/fidelity.md` (per-type behaviour; the single CPython match stated as one measurement, not a guarantee)
    - Check `docs/fragment-encoding.md` from task 6.5 is complete; do not overwrite its measurements
    - `README.md`: what the project does, the 22 % sample figure with its sample size, the unknowns, how to run commands, the contact-URL config, the proxy deployment, the dependency justifications and the MIT licence
    - _Requirements: 6.9, 7.6, 10.10, 14.6_

- [ ] 18. Add CI and Pages deploy
  - [ ] 18.1 Create `.github/workflows/ci.yml`
    - Node 24, `npm ci`, `npm run typecheck`, `npm test`
    - _Requirements: 15.5_

  - [ ] 18.2 Create `.github/workflows/pages.yml`
    - Build with `npm run build` and deploy `dist/` to GitHub Pages using the official Pages actions
    - _Requirements: 15.2, 15.5_

- [ ] 19. Add the single end-to-end check
  - [ ] 19.1 Create `playwright.config.ts` and `tests/e2e/recover.spec.ts`
    - Serve the built site, paste a fixture embed reference, confirm status `recoverable`, supply the fixture capture through the Manual adapter, run the lesson and check its output, check the Replacement_URL and snippet are shown, then open the Replacement_URL in a fresh page and confirm the same lesson loads with no request for lesson data
    - Wired to `npm run test:e2e` only; excluded from `npm test`
    - _Requirements: 15.4, 7.2, 5.2_

- [ ] 20. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Task 6.5 (length measurement) and task 10.2 (fixture scan) are not optional because the requirements name them.
- Each property test sits directly after the module it checks, so errors surface early.
- The proxy and the index builder share `core/` code for URL validation, backoff and shard tuples.
- Real Trinket lesson code must never be committed. The e2e and fixture lessons are all written for this project.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["3.1", "4.1", "5.1", "6.1", "7.1", "8.1"] },
    { "id": 4, "tasks": ["3.2", "4.2", "5.2", "6.2", "6.5", "7.2", "8.2", "8.3"] },
    { "id": 5, "tasks": ["4.3", "5.3", "6.3", "7.3", "8.4"] },
    { "id": 6, "tasks": ["4.4", "5.4", "6.4", "7.4", "8.5"] },
    { "id": 7, "tasks": ["4.5", "5.5", "8.6"] },
    { "id": 8, "tasks": ["4.6"] },
    { "id": 9, "tasks": ["9"] },
    { "id": 10, "tasks": ["10.1", "11.1", "12.1", "12.2", "12.3", "13.1"] },
    { "id": 11, "tasks": ["10.2", "10.3", "11.2", "11.3", "12.4", "13.2"] },
    { "id": 12, "tasks": ["11.4"] },
    { "id": 13, "tasks": ["11.5", "11.6"] },
    { "id": 14, "tasks": ["13.3"] },
    { "id": 15, "tasks": ["13.4"] },
    { "id": 16, "tasks": ["13.5"] },
    { "id": 17, "tasks": ["13.6"] },
    { "id": 18, "tasks": ["14"] },
    { "id": 19, "tasks": ["15.1", "16.1"] },
    { "id": 20, "tasks": ["15.2", "15.3", "16.2", "16.3"] },
    { "id": 21, "tasks": ["15.4", "16.4"] },
    { "id": 22, "tasks": ["17.1", "18.1", "18.2", "19.1"] },
    { "id": 23, "tasks": ["20"] }
  ]
}
```
