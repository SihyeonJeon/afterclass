# Implementation Plan: Afterclass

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
    - Generators cover both code variants in the observed layout (entity-like text, quotes, backslashes, braces, semicolons, `</script>`-like text escaped as JSON would be, non-ASCII). Also Property 20 (plain-text code is entity-escaped in the capture and decoded exactly once; corrected in task 55) and `tests/core/extract.regression.test.ts`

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

- [x] 15. Implement the Node scripts
  - [x] 15.1 Create `core/src/backoff.ts`, `scripts/config.ts` and `scripts/ia-client.ts`
    - `core/src/backoff.ts`: pure exponential delay function and retry cap constants, shared by the script and the proxy. Add it to the layout list in `.kiro/steering/structure.md`
    - `config.ts` reads the contact URL from an environment variable or a gitignored config file; no URL is hard-coded
    - `ia-client.ts`: `User-Agent` naming the project, plus the contact URL when one is configured (revised: no personal details, and no stop when it is missing; see Requirement 11.2); at most 2 requests in flight (shared across all callers); retry 502, 503 and 504 with backoff up to the cap, then report URL and last status; CDX timeout of at least `CDX_REQUEST_TIMEOUT_MS`; disk cache under `scripts/.cache/` keyed by request URL, returning cached responses without a request
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_

  - [x]* 15.2 Write tests for the IA client with mocked network
    - Header content, missing contact URL, concurrency never above 2, retry then give-up, cache hit sends no request, and a property test that the backoff delay never decreases across attempts and respects the cap
    - File: `tests/scripts/ia-client.test.ts`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.7, 11.8_

  - [x] 15.3 Create `scripts/build-index.ts`
    - For each recognized type segment, query `url=trinket.io/embed/<type>/` with `matchType=prefix`, `filter=statuscode:200`, `collapse=urlkey`, `fl=original,timestamp` and increasing `page` until a page has no rows, through the shared client
    - Parse rows with `core` helpers; skip malformed URLs and non-14-digit timestamps and log the skipped count; keep the newest timestamp per ID; write `manifest.json` (shard prefixes, entry count, build date) and one shard per 2-hex prefix as sorted 4-tuples to `app/public/index/`; deterministic output; no lesson content
    - Separate the pure row-to-shards logic from the I/O so it can be tested
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_

  - [x]* 15.4 Write tests for the index builder logic
    - Property test that the newest capture per ID is kept, a determinism test (same rows give identical bytes), and a round-trip test that every written entry is found by `resolveReferences` using its own ID
    - File: `tests/scripts/build-index.test.ts`
    - _Requirements: 10.5, 10.8, 10.9_

- [x] 16. Implement the fetch proxy
  - [x] 16.1 Create `proxy/src/allow.ts`
    - Thin wrapper over `core/wayback-url.validate`; no separate URL logic
    - _Requirements: 12.1, 12.7, 12.10_

  - [x]* 16.2 Write property test for the allow-list
    - **Property 16: Allow-list accepts exactly the capture URL shape**
    - **Validates: Requirements 12.1, 12.2, 12.3, 12.4, 12.9, 12.10**
    - File: `tests/proxy/allow.property.test.ts`, with fixed accepted and rejected examples alongside

  - [x] 16.3 Create `proxy/src/handler.ts`
    - Accept GET and OPTIONS only (405 otherwise); reject non-allow-listed URLs with 403 before any fetch; fetch with redirect handling set to manual and return 502 when the upstream redirects to a URL the allow-list rejects; add CORS headers to every response; send the shared `User-Agent`, cap upstream requests at 2 in flight, and retry 503 and 504 using `core/backoff`
    - Take the request URL, contact URL and fetch function as parameters so the handler is testable without a platform
    - _Requirements: 11.9, 12.2, 12.3, 12.4, 12.5, 12.6, 12.8_

  - [x]* 16.4 Write unit tests for the handler
    - Mocked `fetch`: 403 for rejected URLs with no upstream call, 405 for other methods, 502 on off-allow-list redirect, CORS headers present, `User-Agent` sent, retry on 503
    - File: `tests/proxy/handler.test.ts`
    - _Requirements: 11.9, 12.2, 12.5, 12.6, 12.8_

- [x] 17. Write the required documentation
  - [x] 17.1 Write `docs/` files and `README.md`
    - `docs/adapter-contract.md`, `docs/index-format.md` (manifest, 2-hex shards, tuple layout, per-type CDX queries), `docs/fidelity.md` (per-type behaviour; the single CPython match stated as one measurement, not a guarantee)
    - Check `docs/fragment-encoding.md` from task 6.5 is complete; do not overwrite its measurements
    - `README.md`: what the project does, the 22 % sample figure with its sample size, the unknowns, how to run commands, the contact-URL config, the proxy deployment, the dependency justifications and the MIT licence
    - _Requirements: 6.9, 7.6, 10.10, 14.6_

- [x] 18. Add CI and Pages deploy
  - [x] 18.1 Create `.github/workflows/ci.yml`
    - Node 24, `npm ci`, `npm run typecheck`, `npm test`
    - _Requirements: 15.5_

  - [x] 18.2 Create `.github/workflows/pages.yml`
    - Build with `npm run build` and deploy `dist/` to GitHub Pages using the official Pages actions
    - _Requirements: 15.2, 15.5_

- [x] 19. Add the single end-to-end check
  - [x] 19.1 Create `playwright.config.ts` and `tests/e2e/recover.spec.ts`
    - Serve the built site, paste a fixture embed reference, confirm status `recoverable`, supply the fixture capture through the Manual adapter, run the lesson and check its output, check the Replacement_URL and snippet are shown, then open the Replacement_URL in a fresh page and confirm the same lesson loads with no request for lesson data
    - Wired to `npm run test:e2e` only; excluded from `npm test`
    - _Requirements: 15.4, 7.2, 5.2_

- [x] 20. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

- [x] 21. Fidelity fixtures and the engine measurement harness (Requirements 16, 21)
  - [x] 21.1 Write the Fidelity_Fixtures under `tests/fixtures/runtime/`
    - One original lesson per construct, each wrapped in the `trinketObject` page shape with `"__fixture": true` via `wrapLessonInCapturePage`: `turtle-color-form` (the colour argument form found by experiment; record the exact form in `docs/runtime-fidelity.md`), `addshape-image`, `turtle-handlers` (`onclick`, `onkey`), `processing-sketch` (`setup`, `draw`, mouse handler), `emoji-print` (printed emoji literal, Python 2 semantics), `sensehat-basic` (`SenseHat()`, `clear()`, `get_temperature_from_pressure()`, one LED matrix call)
    - No code from any real Trinket lesson. The existing fixture scan (task 10.2) must still pass
    - _Requirements: 16.1, 14.1, 14.5_

  - [x] 21.2 Create `core/src/engine-report.ts` (pure)
    - Types: `EngineName`, `ObservedResult` (`finished normally` | `finished with a failure` with error type and message | `did not finish`), `EngineTableRow` (fixture, engine, engine version, result, run date), `EngineTableFacts` (which constructs and modules each engine is recorded as rejecting or running with a difference)
    - `buildVerifyReport(outcomes)` returning per-fixture/engine rows, the three counts, the list of fixtures not run; the three counts sum to the number of fixtures run. Also `renderEngineTableMarkdown(rows)` used to write the doc
    - No DOM, no network, no Node-only APIs
    - _Requirements: 16.3, 21.2, 21.3, 21.5_

  - [x]* 21.3 Write property test for report counts
    - **Property 25: Verification report counts always sum to the total**
    - **Validates: Requirements 21.3**
    - File: `tests/core/engine-report.property.test.ts`

  - [x] 21.4 Create the measurement harness `tests/e2e/verify-app.ts` and its static harness page
    - Playwright script (run with `tsx`, wired to a `verify:runtime` npm script, separate from `npm test`) that loads each Fidelity_Fixture's extracted code into a minimal harness page under `tests/e2e/harness/` and runs it once per engine in a real browser, recording one Observed_Result per fixture and engine pair with the error type and message. A fixture that fails to run is recorded and the remaining fixtures continue
    - Stock_Engine is `app/public/vendor/skulpt/`. The candidate Fork_Engine (`trinketapp/skulpt-dist` 0.11.1.34 plus `processing.sk`) is staged in the gitignored `scripts/.cache/` for measurement only and is not committed before task 22.2 adopts it. Record its source revision
    - Writes `docs/engine-table.json` (typed rows from 21.2) and prints the report. Report contains no real lesson text
    - _Requirements: 16.2, 16.3, 21.1, 21.4_

  - [x] 21.5 Run the harness and write `docs/runtime-fidelity.md`
    - Run `npm run verify:runtime` once, generate the Engine_Table section from `docs/engine-table.json` (fixture, engine, version, Observed_Result with error type and message, run date)
    - Add the per-fixture Engine_Choice lines (filled in by task 22.1), the outside check on seven lessons stated as one outside check and not as a rate, and a note that fixture results describe the fixtures only
    - _Requirements: 16.3, 16.4, 16.10, 21.7_

- [x] 22. Engine decision, vendoring and regression checks (Requirement 16)
  - [x] 22.1 Add the `EngineChoice` map to `core/src/fidelity.ts`
    - Pure map from construct or lesson type to engine (`stock` | `fork`) built from the Engine_Table. Where the Fork_Engine fails a fixture the Stock_Engine runs, keep the Stock_Engine for that construct, or record the regression and the reason in `docs/runtime-fidelity.md`
    - Update the per-fixture choice lines in `docs/runtime-fidelity.md`, each citing its Engine_Table row
    - _Requirements: 16.4, 16.5, 16.8_

  - [x] 22.2 Vendor the Fork_Engine if it is adopted for any construct
    - Copy files to `app/public/vendor/skulpt-dist/` (and `app/public/vendor/processing-sk/` only if the Processing choice needs it), same-origin static assets, no CDN reference
    - Add licence text, source repository and exact revision to `THIRD_PARTY_NOTICES.md` and `app/public/THIRD_PARTY_NOTICES.md` in the same form as the Stock_Engine entry
    - If the Engine_Table does not support adopting it, make no vendoring change and record that decision in `docs/runtime-fidelity.md`
    - _Requirements: 16.6_

  - [x] 22.3 Select the engine per lesson in the Runner
    - `runner.html` and `runner-main.ts` load the engine chosen by `EngineChoice` (static same-origin script only) and show the engine name and version in the Fidelity_Note. Existing single-engine behaviour is unchanged when only the Stock_Engine is used
    - _Requirements: 16.7, 16.8_

  - [x]* 22.5 Write unit tests for `EngineChoice`
    - Choice per fixture matches the Engine_Table data in `docs/engine-table.json`; Stock_Engine is kept where the Fork_Engine regresses
    - _Requirements: 16.4, 16.5_

  - [x] 22.4 Add regression fixtures and checks for each shipped engine
    - Extend `tests/e2e/verify-app.ts` with original fixtures and checks for: imports between Lesson files, `open()` of a Lesson file, `input()` prompting, Stop within `RUNNER_STOP_TIMEOUT_MS`, the sandbox attribute (`allow-scripts` without `allow-same-origin`), and no third-party requests by default. Run each under every shipped engine and report passed or failed
    - Parameterize the existing Requirement 5 unit tests (task 11.6) over the shipped engines where they depend on the engine
    - _Requirements: 16.7, 16.9, 5.4, 5.5, 5.10, 15.6_

- [x] 23. Sense HAT emulator (Requirement 17)
  - [x] 23.1 Create `app/src/runner/sense-hat.ts`
    - Skulpt module shim registered with whichever engine runs the lesson: `SenseHat()`, `clear`, `set_pixel`, `get_pixel`, `set_pixels`, `get_pixels`, `show_message`, `show_letter`, `get_temperature`, `get_temperature_from_pressure`, `get_humidity`, `get_pressure`
    - Fixed Emulated_Values table, identical on every run. Any unsupported attribute raises `AttributeError` and returns no invented value
    - Export pure `scanSenseHatCalls(code)` (best-effort static scan, same style as `scanImports`) and the supported-call list constant
    - _Requirements: 17.1, 17.3, 17.4, 17.6, 17.7_

  - [x] 23.2 Render the LED matrix and wire the emulator into the Runner
    - 64-cell grid of `<div>` elements next to the output pane, colours set by property assignment (no `innerHTML`); "emulated values" text beside the matrix and every sensor reading
    - Load the shim when a Lesson imports `sense_hat`; list unsupported calls found before the run and reached during the run in the output pane and the fidelity report
    - Record the exact supported-call list in `docs/runtime-fidelity.md`. Keep the Requirement 6.11 fallback when the shim is not registered
    - _Requirements: 17.2, 17.5, 17.6, 17.7, 17.8, 17.9, 6.11_

  - [x]* 23.3 Write property test for the pixel round trip
    - **Property 24: Sense HAT pixel round trip**
    - **Validates: Requirements 17.10**
    - File: `tests/core/sense-hat.property.test.ts`

  - [x]* 23.4 Write unit tests for the shim
    - Fixed sensor values on repeated calls, unsupported call raises `AttributeError`, `scanSenseHatCalls` on example sources, LED cell colours read back from the DOM, source scan shows no `innerHTML` in the shim
    - _Requirements: 17.3, 17.4, 17.6, 17.7, 17.9_

- [x] 24. Processing canvas or precise unsupported classification (Requirement 18)
  - [x] 24.1 Provide the Processing_Canvas in the Runner sandbox
    - Create the canvas in `runner.html` before the program starts and pass it to the `processing` module when an engine in the Engine_Choice provides it; run `size`, `frameRate`, `run`, `setup`, `draw` and mouse handlers on it; Stop (iframe reload) ends the draw loop within `RUNNER_STOP_TIMEOUT_MS`
    - When the canvas cannot be provided or no engine provides `processing`, mark the module as unsupported for the classifier (task 26.1) with the cause from the Engine_Table, and show the lesson files read-only with the module named
    - Add the `processing` fixture result under each engine to `docs/runtime-fidelity.md`
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6_

  - [x]* 24.2 Write tests for the Processing path
    - Example test of canvas creation and Stop timing against the `processing-sketch` fixture, parameterized over shipped engines; unit test of the unsupported message naming `processing`
    - _Requirements: 18.1, 18.3, 18.4, 18.5_

- [x] 25. Archived image assets on opt-in (Requirement 19)
  - [x] 25.1 Extract asset URLs
    - Add `AssetReference { name, url }` and `Lesson.assetReferences` to `core/src/types.ts`; keep `assetNames`. `extractLesson` returns the `url` as written and never fetches it; update `wrapLessonInCapturePage` to write asset urls
    - _Requirements: 19.1, 4.12_

  - [x]* 25.2 Extend the extraction round-trip property to asset references
    - **Property 10: Extraction round trip** (extended generator: zero to three assets with name and url)
    - **Validates: Requirements 4.14, 19.1**
    - File: `tests/core/extract.property.test.ts`

  - [x] 25.3 Add `buildAssetImageUrl` and `assetAvailability`
    - `core/src/wayback-url.ts`: `buildAssetImageUrl(timestamp, assetUrl)` returns `https://web.archive.org/web/<timestamp>im_/<assetUrl>` with inputs unmodified
    - `core/src/fidelity.ts`: pure `assetAvailability(assetUrl, index)` returning `archived copy available`, `no archived copy found` or `availability unknown` from already-loaded index data only. No network-capable code path
    - _Requirements: 19.2, 19.3, 19.6_

  - [x]* 25.4 Write property test for the archived image URL
    - **Property 21: Archived image URL has the `im_` capture shape**
    - **Validates: Requirements 19.1, 19.6**
    - File: `tests/core/wayback-url.property.test.ts`

  - [x] 25.5 Add the opt-in fields to the fragment codec
    - `FragmentPayload` gains optional `assetReferences` (at most 20, each field at most 100 code points) and `archivedImageMode`; the decoder applies the caps and defaults to `[]` and `false`; no version change; update `docs/fragment-encoding.md` with measured added length
    - _Requirements: 19.9, 19.12, 19.15, 7.8_

  - [x]* 25.6 Write property test for asset and flag round trip
    - **Property 22: Fragment round trip preserves asset references and the image-mode flag**
    - **Validates: Requirements 7.11, 19.15**
    - File: `tests/core/fragment.property.test.ts`

  - [x] 25.7 Add the runner CSP
    - `app/csp.ts`: `buildRunnerCsp(dev)` allowing `img-src 'self' data: https://web.archive.org` and no other new origin; apply it to `runner.html`. Document in `docs/runtime-fidelity.md` and in the control's description text that the policy is static and the request gate is application code
    - _Requirements: 19.10, 19.11_

  - [x]* 25.10 Write unit test for the runner CSP
    - Output contains exactly one new origin, `web.archive.org`, in `img-src` and no other host
    - _Requirements: 19.10_

  - [x] 25.8 Map assets to archived copies in the Runner
    - Mode starts off; the control labelled "load archived images from web.archive.org" turns it on for the current Lesson; while on, map each used asset name to the `buildAssetImageUrl` URL and load it as an image; a failed image is named in the output pane and the program continues; while off, send no request to `web.archive.org` or any asset URL
    - A Replacement_URL that records the mode opens with the mode shown on, the off control visible, and no image loaded before that state is shown
    - _Requirements: 19.4, 19.5, 19.6, 19.7, 19.8, 19.9_

  - [x] 25.9 Show assets and carry the flag in the app UI
    - In `app/src/ui/lesson.ts` list each asset with its availability text; keep the Requirement 6.10 statement and add the mode state to the Fidelity_Note
    - In `app/src/ui/replacement.ts` include `assetReferences` and the mode flag in the payload; over the limit, report both numbers and offer the Replacement_URL without asset urls and with the mode off
    - _Requirements: 19.2, 19.12, 19.13, 19.14, 6.10_

  - [x]* 25.11 Write unit tests for asset behaviour
    - No request before opt-in (mocked `fetch` and image loader), failed-image message, over-limit fallback, availability text for each of the three cases
    - _Requirements: 19.2, 19.3, 19.7, 19.8, 19.13_

- [x] 26. Fidelity classifier update and agreement test (Requirement 20)
  - [x] 26.1 Implement `classifyLessonFidelity` in `core/src/fidelity.ts`
    - Returns exactly one `FidelityClass` (`runs` | `runs with notes` | `can't run here`) with notes, from the Lesson, `EngineChoice` and `EngineTableFacts`, following the rules in the design (assets or `sense_hat` or run-with-difference gives `runs with notes`; unsupported module or construct, or a rejected non-ASCII literal, gives `can't run here` and names it; `python3` is at most `runs with notes` with the unknown-fidelity note). Never throws; idempotent. Keep `classifyFidelity(type)` as a wrapper
    - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.10, 20.11, 17.8, 18.4, 18.5_

  - [x]* 26.2 Write property test for classification rules
    - **Property 23: Fidelity classification rules hold for every lesson shape, and the classifier never throws or disagrees with itself**
    - **Validates: Requirements 17.1, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.10, 20.11**
    - File: `tests/core/fidelity.property.test.ts`

  - [x] 26.3 Write the agreement test `tests/core/fidelity-agreement.test.ts`
    - For every Fidelity_Fixture, compare the predicted class with the Observed_Result from `docs/engine-table.json` (`runs` and `runs with notes` agree only with finished normally; `can't run here` agrees only with finished with a failure). A fixture with no recorded result fails the test
    - _Requirements: 20.7, 20.8, 20.9_

  - [x] 26.4 Show the class in the UI
    - Use `classifyLessonFidelity` in `app/src/ui/lesson.ts` and the runner fidelity area: show the class and notes; for `can't run here` show the named cause and the files read-only, with no Run control and no "recovered", "revived" or "restored" wording; state that fixture results describe the fixtures only
    - _Requirements: 21.6, 21.7, 6.7_

- [x] 27. Extend the verification script and report (Requirement 21)
  - [x] 27.1 Extend `tests/e2e/verify-app.ts`
    - Run every Fidelity_Fixture under every shipped engine plus the task 22.4 regression checks; add the predicted Fidelity_Class to each row; print and write the report with the three counts (sum equals fixtures run) and a "not run" list; exit non-zero if any fixture was not run; regenerate `docs/engine-table.json`
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5_

  - [x]* 27.2 Write tests for the report
    - Unit test that the report lists failures with error type and message and continues after a failing fixture, and a scan test that the report and `docs/runtime-fidelity.md` contain no `trinketObject` text or non-fixture lesson text
    - File: `tests/core/engine-report.test.ts`
    - _Requirements: 21.2, 21.4, 21.8_

- [x] 28. Final checkpoint - runtime fidelity
  - Run `npm test`, `npm run typecheck` and `npm run build`; ensure all pass, ask the user if questions arise.

- [x] 29. Index builder changes and the real index (Requirements 10, 24)
  - [x] 29.1 Update tasks 15.1 and 15.3 as Requirement 24 states: `fl` with status and media type, `to`, `sort=reverse`, the Capture_Cutoff, five-element tuples, `complete`/`missing`/`totalsByType` in the manifest, time budget, resume from cache; pure row logic in `core/src/index-build.ts`
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7, 24.9_
  - [x] 29.2 Run `npm run build:index`, commit the result under `app/public/index/`, move the sample index to `tests/fixtures/index/`, write `docs/index-build.md` with the totals per type
    - _Requirements: 24.1, 24.7_
  - [x] 29.3 Show the partial notice in the App when the manifest says `complete: false`
    - _Requirements: 24.8_

- [x] 30. Live check (Requirements 2, 25)
  - [x] 30.1 `core/src/live-check.ts` and `app/src/adapters/live-check.ts`; wire into `app/src/main.ts`; wording per outcome in `app/src/ui/results.ts`; note beside the paste box; `connect-src` adds `https://archive.org`
    - _Requirements: 2.9, 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8_
  - [x]* 30.2 Tests: parse outcomes (including `error` key as unavailable, post-cutoff snapshot, wrong ID), CSP, wording, no check for indexed references
    - _Requirements: 25.2, 25.7_

- [x] 31. Engine default per type and new fixtures (Requirements 22)
  - [x] 31.1 Add multi-file fixtures `turtle-color-variables` (sibling module, integer variables, tuple variable) and `processing-loadimage`; extend the generator and the measurement
    - _Requirements: 22.1, 22.2_
  - [x] 31.2 Add the `?engine=` override, measure each fixture under each default, record the comparison in `docs/runtime-fidelity.md`, set `DEFAULT_ENGINE_BY_TYPE`
    - _Requirements: 22.3, 22.4, 22.5, 22.6_

- [x] 32. Archived images for `loadImage`, and the circular import note (Requirement 23)
  - [x] 32.1 Fix `Sk.imageProxy`, add `errorNote`, wording with the mode off and on
    - _Requirements: 23.1, 23.2, 23.3_
  - [x] 32.2 `scanCircularImports` and the classifier note
    - _Requirements: 23.4_

- [x] 33. First-screen odds wording (Requirement 26)
  - [x] 33.1 State 60 sampled, 41 answered, 9 usable
    - _Requirements: 26.1, 26.2_

- [x] 34. Browser verification (Requirement 27)
  - [x] 34.1 Extend `tests/e2e/verify-app.ts`: real-index lookup, live-check wording with a mocked network, the new fixtures
    - _Requirements: 27.3_

- [x] 35. Final checkpoint for tasks 15, 16 and 29-34
  - Run `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`; report what failed.

- [x] 36. Asset addresses survive the fragment (Requirement 28)
  - [x] 36.1 Raise the limits and add the compact form in `core/src/fragment.ts`; update `docs/fragment-encoding.md` with the measured length for 21 assets
    - _Requirements: 28.1, 28.2, 28.3, 28.5_
  - [x] 36.2 Property and unit tests: round trip for both shapes, over-limit drop, 21-asset budget
    - _Requirements: 28.4, 28.5_
  - [x] 36.3 Give `processing-loadimage` and the regression lesson addresses of the real shape and length; add the browser check that opens a Replacement_URL with the mode on, sees the `im_/` requests, a finished run and drawn pixels
    - _Requirements: 28.6, 28.7_

- [x] 37. 24-character IDs (Requirement 29)
  - [x] 37.1 Parser, shard decoder, row decision, lookup and capture URL accept 24-character IDs; tests including properties
    - _Requirements: 29.1, 29.2, 29.4_
  - [x] 37.2 Rebuild the index from the cache (no request) and record before and after in `docs/index-build.md`
    - _Requirements: 29.3_

- [x] 38. Demonstration, guided steps, identity (Requirement 30)
  - [x] 38.1 Demo lesson, demo capture and demo index in fixtures, copied to `app/public/demo/`; copy-equality and marker tests
    - _Requirements: 30.1, 30.2_
  - [x] 38.2 Stage model (`app/src/ui/stages.ts`) with unit tests; demo driver; wiring in the first screen
    - _Requirements: 30.1, 30.3, 30.4_
  - [x] 38.3 Numbered manual steps with states in the lesson panel
    - _Requirements: 30.5, 30.6_
  - [x] 38.4 Typeface, tokens, theme, dead-frame transition; notices; contrast, reduced-motion and 320 px checks
    - _Requirements: 30.7, 30.8, 30.9_
  - [x] 38.5 Screenshots under `docs/screens/` and a list of what looks wrong
    - _Requirements: 30.10_

- [x] 39. Documentation, CI, Pages and the end-to-end check (tasks 17 to 20; Requirement 31)
  - [x] 39.1 Product name constant; README with the marked live URL line; docs files named in task 17
    - _Requirements: 31.1, 31.2_
  - [x] 39.2 `ci.yml` and `pages.yml` with pinned actions
    - _Requirements: 31.3_
  - [x] 39.3 `tests/e2e/playwright.config.ts` and `tests/e2e/recover.spec.ts`
    - _Requirements: 31.4_
  - [x] 39.4 Final checkpoint: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`, `npm run verify:app`, `npm run test:e2e`
    - _Requirements: 31.4_

- [x] 40. Archived image rule (Requirement 32)
  - [x] 40.1 `core/src/asset-images.ts` and `buildLatestAssetImageUrl`; unit and property tests (order, dedupe, 14-digit rule)
    - _Requirements: 32.1_
  - [x] 40.2 Parallel preload with attempts, per-attempt and per-asset timeouts, progress and abort in `archived-images.ts`; tests with fake timers
    - _Requirements: 32.1, 32.2, 32.4, 32.5, 32.6_
  - [x] 40.3 Runner: all assets available, progress text, Stop during loading, per-asset result list and summary line
    - _Requirements: 32.2, 32.3, 32.5, 32.6, 32.7_
  - [x] 40.4 Browser checks with the archive intercepted: 500 then PNG; names built at run time; 21 assets with at most 6 in flight, progress, a hanging asset
    - _Requirements: 32.9_
  - [x] 40.5 `docs/runtime-fidelity.md`: the rule and its limits
    - _Requirements: 32.8_

- [x] 41. Runner page policy and editor (Requirement 33)
  - [x] 41.1 Hash in the Runner `style-src`; test computing the hash from the vendored file; browser check for zero violations on turtle, Processing and plain lessons
    - _Requirements: 33.1, 33.2_
  - [x] 41.2 Gutter scrolls with the code; browser check comparing positions
    - _Requirements: 33.3_

- [x] 42. Exact states (Requirement 34)
  - [x] 42.1 Rename the class to "runs here"; report, summary text and table; remove "revived"; update tests and docs
    - _Requirements: 34.1, 34.2, 34.3_
  - [x] 42.2 Say the python3 sentence once; table blocks at 390 px
    - _Requirements: 34.4, 34.5_

- [x] 43. Identity (Requirement 35)
  - [x] 43.1 Extractor returns `shortCode` and `objectId`; `core/src/identity.ts`; unit and property tests
    - _Requirements: 35.1, 35.2, 35.7_
  - [x] 43.2 Fixture wrapper and generator carry the identity; mismatch and no-key fixtures
    - _Requirements: 35.6_
  - [x] 43.3 Panel behaviour: mismatch notice with own entry, unverified acknowledgement, report field
    - _Requirements: 35.3, 35.4, 35.5, 34.3_

- [x] 44. Demonstration in the dead frame (Requirement 36)
  - [x] 44.1 Frame markup, hooks, start/restart, scrolling, full width while shown; CSS
    - _Requirements: 36.1, 36.2, 36.3, 36.4_
  - [x] 44.2 Browser check at 1280x800 and 390x844; screenshots
    - _Requirements: 36.5_

- [x] 45. Final checkpoint for tasks 40 to 44: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`, `npm run verify:app`, `npm run test:e2e`, `npm run screens`

- [x] 46. Archived image limits and the stall question (Requirement 37)
  - [x] 46.1 Probe `tests/e2e/archive-timing.ts`: load times at parallelism 1, 3, 6; the old 8 s rule; what the platform exposes
    - _Requirements: 37.1, 37.2_
  - [x] 46.2 Set the limits from the measurement; `onStall`, skipped assets and the question in the Runner; unit tests with fake timers
    - _Requirements: 37.1, 37.3, 37.4, 37.5, 37.6_
  - [x] 46.3 Browser check with the archive intercepted: 21 failing assets, question after 3, try the rest, skip
    - _Requirements: 37.7_
  - [x] 46.4 `docs/runtime-fidelity.md`: measured times, the limits and the reason, the stall rule
    - _Requirements: 37.1, 37.2_

- [x] 47. Wording pass and its test (Requirement 38)
  - [x] 47.1 `tests/app/wording.test.ts` over the listed documents and the UI strings
    - _Requirements: 38.7_
  - [x] 47.2 Revise the documents, steering files and UI strings until the test passes, keeping every fact and number
    - _Requirements: 38.1 to 38.6_

- [x] 48. Submission text (Requirement 39)
  - [x] 48.1 `docs/submission.md`, five sections, checked by the wording test
    - _Requirements: 39.1 to 39.5_

- [x] 49. Final checkpoint for tasks 46 to 48: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`, `npm run verify:app`, `npm run test:e2e`, `npm run screens`

- [x] 50. The repeated outside check in the documents (Requirement 40)
  - [x] 50.1 Update README template and README, `docs/runtime-fidelity.md`, `docs/kiro-usage.md`, `docs/submission.md` and the "What to expect" text with the figures, the history and the cause of the seventh
    - _Requirements: 40.1 to 40.4_
  - [x] 50.2 Check table rows in the wording test and fix `docs/kiro-hooks.md`
    - _Requirements: 40.5_

- [x] 51. Hooks that see the shell (Requirement 41)
  - [x] 51.1 `scripts/hooks/capture-rule.ts` shared by the write guard, the shell hook and the pre-commit check, with tests
    - _Requirements: 41.2, 41.5_
  - [x] 51.2 `tree-watch.ts` and `after-shell.ts`, registered as a `PostToolUse` hook for `execute_bash`, with tests
    - _Requirements: 41.1, 41.4_
  - [x] 51.3 `guard-staged.ts` and `scripts/install-git-hook.ts`, `npm run prepare`, with tests
    - _Requirements: 41.3_
  - [x] 51.4 Exercise each hook, keep the log lines, update `docs/kiro-hooks.md` and the hooks paragraph of `docs/kiro-usage.md`
    - _Requirements: 41.4_

- [x] 52. Saved pages and wrong inputs (Requirement 42)
  - [x] 52.1 `core/src/saved-page.ts` with fixtures for `.html`, `.mhtml` (quoted-printable and base64) and `.webarchive` (XML and binary), and property tests
    - _Requirements: 42.3, 42.6_
  - [x] 52.2 `core/src/capture-input.ts`: diagnosis, toolbar flag, platform keys, with tests
    - _Requirements: 42.1, 42.4, 42.5_
  - [x] 52.3 Manual adapter: bytes, link drops, file chooser; lesson panel: keys per platform, equal alternatives, messages
    - _Requirements: 42.1 to 42.5_
  - [x] 52.4 Browser checks for each accepted and each wrong input kind
    - _Requirements: 42.7_

- [x] 53. The bookmarklet (Requirement 43)
  - [x] 53.1 Try each route in a browser; write the results in `docs/adapter-contract.md`
    - _Requirements: 43.1_
  - [x] 53.2 `core/src/handoff.ts`, the boot-time reader in `main.ts`, the panel text, with tests
    - _Requirements: 43.2 to 43.4_
  - [x] 53.3 Browser check of the bookmarklet against a stand-in capture page on another origin
    - _Requirements: 43.2, 43.3_

- [x] 54. Final checkpoint for tasks 50 to 53: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`, `npm run verify:app`, `npm run test:e2e`, `npm run screens`

- [x] 55. Correct the `code` decoding (Requirement 4.9 and 4.10)
  - [x] 55.1 Extractor decodes `code` one level, then reads an array or one plain file; `wrapLessonInCapturePage` writes variant A entity-escaped (options once, twice, none); Property 20 and the regression tests rewritten; fixtures regenerated
    - _Requirements: 4.9, 4.10, 4.11, 4.14_
  - [x] 55.2 Correct `docs/pbt-findings.md` and `docs/kiro-usage.md`
    - _Requirements: 4.9_

- [x] 56. Language rules for type `python` (Requirement 44)
  - [x] 56.1 `core/src/language-rules.ts`, unit and property tests, `runProgram` options, Runner note
    - _Requirements: 44.1 to 44.4, 44.7_
  - [x] 56.2 Six fixtures, harness `future` option, before and after table in `docs/runtime-fidelity.md`, fixtures that assumed Python 3 print rules adjusted
    - _Requirements: 44.5, 44.6_

- [x] 57. A way back for a lesson that does not fit a link (Requirement 45)
  - [x] 57.1 `app/src/ui/long-lesson.ts`: provenance text, safe names, zip, standalone page; tests
    - _Requirements: 45.2, 45.3_
  - [x] 57.2 `scripts/build-standalone.ts`, engine loader and fragment block in the Runner, `npm run build` runs it; CSP by hash
    - _Requirements: 45.3, 45.4_
  - [x] 57.3 Replacement panel reason and downloads; `MAX_MESSAGE_FRAGMENT_LENGTH` raised
    - _Requirements: 45.1, 45.5_
  - [x] 57.4 Browser check: lesson over the limit, both downloads, the page opened from disk
    - _Requirements: 45.6_

- [x] 58. Floods of output and the running state (Requirement 46)
  - [x] 58.1 `core/src/output-cap.ts` with property tests; throttled capped output pane; the dropped count; state text
    - _Requirements: 46.1 to 46.3_
  - [x] 58.2 Flood fixture and browser check (cap, drop count, responsiveness, Stop, first frame)
    - _Requirements: 46.2 to 46.4_

- [x] 59. Second measurement in the documents; proxy gzip (Requirement 47)
  - [x] 59.1 README template and README, `docs/runtime-fidelity.md`, `docs/kiro-usage.md`, `docs/submission.md` and "What to expect"
    - _Requirements: 47.1, 47.2_
  - [x] 59.2 Proxy decodes gzip; test with a gzip-encoded upstream body
    - _Requirements: 47.3_

- [x] 60. Final checkpoint for tasks 55 to 59: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`, `npm run verify:app`, `npm run test:e2e`, `npm run screens`

- [x] 61. Measurement 3 and the corrected record (Requirement 48)
  - [x] 61.1 Fill the `measurement-3` block in `docs/runtime-fidelity.md`; update the README template and README, `docs/submission.md`, `docs/kiro-usage.md` and the "What to expect" text; remove the "not yet measured" sentences
    - _Requirements: 48.1 to 48.5, 48.7_
  - [x] 61.2 Correct the Python 2 statement in `docs/kiro-usage.md`
    - _Requirements: 48.6_

- [x] 62. The type table and the files-only types (Requirement 50)
  - [x] 62.1 `core/src/type-support.ts`, with tests; the result rows and the first-screen text take their words from it
    - _Requirements: 50.1_
  - [x] 62.2 Six fixtures (`glowscript`, `blocks`, `music`, `java`, `R`, `pygame`; `blocks` and `music` single plain text), a test of what the lesson panel shows for each, and the zip of the files
    - _Requirements: 50.2, 50.3_

- [x] 63. Assemble an HTML lesson (Requirement 49)
  - [x] 63.1 `core/src/html-lesson.ts`: tokenizer, names, `assembleHtml`, `htmlFramePolicy`; unit tests and Properties 26 to 28
    - _Requirements: 49.2, 49.3, 49.5, 49.11_
  - [x] 63.2 `core/src/frame-messages.ts` validators; `classifyHtmlLesson` and the class text; Property 29; the existing classifier tests that named `html` as unsupported
    - _Requirements: 49.8_
  - [x] 63.3 HTML fixtures for each shape of requirement 49.10, with the sample index and capture pages
    - _Requirements: 49.10_

- [x] 64. The HTML runner and the frame (Requirement 49)
  - [x] 64.1 `lesson-frame.html` and its script (policy meta, probe, write), policy placeholders in `app/csp.ts` and `vite.config.ts`
    - _Requirements: 49.4 to 49.6_
  - [x] 64.2 `html-runner.html` and `html-runner-main.ts`: editor, Refresh, page chooser, hosts, archived images, provenance, "What to expect"
    - _Requirements: 49.7, 49.9_
  - [x] 64.3 The lesson panel, the replacement link and snippet, the downloads and the standalone page for `html`
    - _Requirements: 49.1, 49.9_
  - [x] 64.4 `docs/html-lessons.md` with the security position and the measurements
    - _Requirements: 49.6_

- [x] 65. Browser checks (Requirement 51)
  - [x] 65.1 `tests/e2e/verify-types.ts` and `npm run verify:types`: every HTML shape with opt-ins off and a recording server on another origin; one host on; archived images on with the archive intercepted; refusal; Refresh; the measured result of a script that sets the frame's address
    - _Requirements: 51.1 to 51.3, 51.5_
  - [x] 65.2 The six files-only types in the browser, and the replacement link of each
    - _Requirements: 51.4_

- [x] 66. Documents for the types and the numbers (Requirement 50)
  - [x] 66.1 README template (table from the manifest and the type table), `docs/index-build.md`, `docs/index-format.md`, `docs/fidelity.md`, `docs/submission.md`, first-screen text, the demonstration list; `.kiro/steering/structure.md`
    - _Requirements: 50.4 to 50.6_

- [x] 67. Final checkpoint for tasks 61 to 66: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`, `npm run verify:app`, `npm run verify:types`, `npm run test:e2e`, `npm run screens`, each repeated after the last edit

- [x] 68. Proxy address as a build input and one fact for the documents (Requirements 52, 53)
  - [x] 68.1 `core/src/proxy-config.ts`, `PROXY_URL` in `core/src/product.ts`, `vite.config.ts`, `app/src/config.ts`, `scripts/check-proxy-url.ts`, `.github/workflows/pages.yml`
    - _Requirements: 52.1, 52.2_
  - [x] 68.2 Property test for validation (Property 32) and tests of the build failure message
    - _Requirements: 52.2_
  - [x] 68.3 `proxy/wrangler.toml`, `proxy/README.md`, `npm run proxy:deploy`
    - _Requirements: 52.3, 53.3_
  - [x] 68.4 Proxy handler: refuse another `Origin`; tests for `im_`, `2im_`, other hosts and redirects to an image address; rate and size tests
    - _Requirements: 53.1, 53.2, 53.3_
  - [x] 68.5 Fallback test: an error status, a thrown error and a timeout each show the manual step and the reason for that lesson only
    - _Requirements: 53.4_
  - [x] 68.6 Marked blocks in the documents written by `npm run build:docs`; `tests/app/proxy-docs.test.ts`
    - _Requirements: 52.4, 52.5_

- [x] 69. Sense HAT emulator coverage (Requirement 54)
  - [x] 69.1 `SENSE_HAT_API` table and the test against the fork's `hat.py` names
    - _Requirements: 54.1_
  - [x] 69.2 Host: IMU state, raw values, rotation and flips, gamma, colour, joystick queue and callbacks; Python module to the fork's surface
    - _Requirements: 54.2, 54.4_
  - [x] 69.3 Orientation and joystick controls in `runner.html`, labelled emulated
    - _Requirements: 54.3_
  - [x] 69.4 Fixtures shaped like lessons and the two-engine test
    - _Requirements: 54.5_

- [x] 70. The board beside the code (Requirement 55)
  - [x] 70.1 `runner.html` and `runner.css`
    - _Requirements: 55.1, 55.3_
  - [x] 70.2 Layout check in `tests/e2e/verify-board.ts` (`npm run verify:board`); update `docs/screens/` and look at them
    - _Requirements: 55.2_

- [x] 71. A whole worksheet (Requirement 56)
  - [x] 71.1 `core/src/rewrite.ts` with Properties 30 and 31
    - _Requirements: 56.3, 56.4_
  - [x] 71.2 `core/src/worksheet.ts` queue and block text; tests of one in flight, pause, cancel
    - _Requirements: 56.2, 56.3, 56.5_
  - [x] 71.3 `app/src/ui/worksheet.ts`, wiring in `main.ts`, absent without a proxy
    - _Requirements: 56.1, 56.2_
  - [x] 71.4 Browser check `tests/e2e/verify-worksheet.ts` (`npm run verify:worksheet`): the real handler of `proxy/src/local.ts` with fixture captures behind it
    - _Requirements: 56.2, 56.3_

- [x] 72. Write-up (Requirement 57): `docs/kiro-usage.md`, `docs/runtime-fidelity.md` table, `.kiro/steering/structure.md`
  - _Requirements: 57.1 to 57.3_

- [x] 73. Final checkpoint for tasks 68 to 72: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:runtime`, `npm run verify:app`, `npm run verify:types`, `npm run test:e2e`, `npm run screens`, each after the last edit

- [x] 74. The deployed proxy (Requirement 58)
  - [x] 74.1 Workflow and `check-proxy-url.ts` read `VITE_PROXY_URL`; the line says what the build uses; tests
    - _Requirements: 58.1, 52.1_
  - [x] 74.2 `PROXY_URL` set in `core/src/product.ts`; `proxyBlocks` text for the set state; `npm run build:docs`
    - _Requirements: 58.2, 58.3_
  - [x] 74.3 `proxy/README.md`: what the Worker does and keeps; test of its numbers against the constants
    - _Requirements: 58.4, 58.5_
  - [x] 74.4 `tests/e2e/verify-deployed-proxy.ts` and `npm run verify:deployed`; run it
    - _Requirements: 58.7_
  - [x] 74.7 `liveCheckNote(proxyUrl)` in `app/src/ui/paste.ts`; test of both states
    - _Requirements: 58.10_
  - [x] 74.8 `VITE_PROXY_URL=none` for a manual-only build; the browser checks that need that build use it
    - _Requirements: 58.11_
  - [x] 74.5 `live-url` block in `docs/submission.md`; test; no commit identifiers or session counts test
    - _Requirements: 58.8, 58.9_
  - [x] 74.6 Read README, submission and kiro-usage as a judge; outside observation text; `docs/kiro-usage.md` for this session; `structure.md`
    - _Requirements: 58.6, 58.9, 58.12_

- [x] 75. Final checkpoint for task 74: `npm test`, `npm run typecheck`, `npm run build`, `npm run verify:app`, `npm run verify:worksheet`, `npm run verify:deployed`, `npm run test:e2e`, each after the last edit

- [x] 76. Remove the generalization at its source (Requirement 26)
  - [x] 76.1 `product.md`, `requirements.md` (Context, 26, 31.2, 39.2, Non-Goals), `README.template.md`, `submission.md`, `app/index.html`; replace the tests that required the sentence
    - _Requirements: 26.1, 26.2, 26.3_
  - [x] 76.2 Zero uncontracted negatives in the page, README, submission, usage write-up and UI strings; the test reads the built page
    - _Requirements: 38.2, 38.8_

- [x] 77. First run on a real worksheet (Requirement 59)
  - [x] 77.1 `core/src/worksheet-sample.ts` (addresses and attribution only) and its test
    - _Requirements: 59.2_
  - [x] 77.2 `recoverOne` returns the lesson; `mountWorksheet` options `onRead`, `outputMount`, no "Recover all"; frames as rows
    - _Requirements: 59.3, 59.4, 59.5_
  - [x] 77.3 `app/src/ui/first-run.ts`, new first screen in `app/index.html`, fallback to the bundled demonstration
    - _Requirements: 59.1, 59.6, 59.7, 59.8_

- [x] 78. Two stages (Requirement 60)
  - [x] 78.1 `core/src/recovery-facts.ts`, its tests, the card in the lesson panel
    - _Requirements: 60.1, 60.2, 60.3_
  - [x] 78.2 Orientation demonstration, the audit of the 14 lessons on both engines, and the two-engine comparison of the lesson that differs
    - _Requirements: 60.4, 60.5_

- [x] 79. Measure the first screen (Requirement 61): `tests/e2e/verify-first-run.ts`, before and after figures
    - _Requirements: 61.1, 61.2, 61.3, 61.4, 61.5_

- [x] 80. Screens, README, `docs/submission.md`, `docs/kiro-usage.md` (including the correction), `structure.md`; final checkpoint with the full check set
    - _Requirements: 57, 59, 60, 61_

- [x] 81. The result and its stages in view (Requirement 62)
  - [x] 81.1 `core/src/lesson-title.ts`, `describeStrip`, the `tilt` host command, and their tests
    - _Requirements: 62.2, 62.3, 62.4_
  - [x] 81.2 Page order, strip, two actions, progress bar, narrow runner order (`app/index.html`, `first-run.ts`, `worksheet.ts`, `lesson.ts`, CSS)
    - _Requirements: 62.1, 62.2, 62.3, 62.5_
  - [x] 81.3 `verify:first-run` measures the matrix box, lit pixels, strip, tilt and both engines
    - _Requirements: 62.1, 62.3_
  - [x] 81.4 The `0.0` / `0` finding settled from the sources (`docs/runtime-fidelity.md`); screens, README, `docs/submission.md`, `docs/kiro-usage.md`, `structure.md`; final checkpoint with the full check set
    - _Requirements: 62.6, 62.7_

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
    { "id": 23, "tasks": ["20"] },
    { "id": 24, "tasks": ["21.1", "21.2"] },
    { "id": 25, "tasks": ["21.3", "21.4"] },
    { "id": 26, "tasks": ["21.5"] },
    { "id": 27, "tasks": ["22.1", "22.2"] },
    { "id": 28, "tasks": ["22.3", "22.5"] },
    { "id": 29, "tasks": ["22.4"] },
    { "id": 30, "tasks": ["23.1"] },
    { "id": 31, "tasks": ["23.2", "23.3", "23.4"] },
    { "id": 32, "tasks": ["24.1"] },
    { "id": 33, "tasks": ["24.2"] },
    { "id": 34, "tasks": ["25.1", "25.3"] },
    { "id": 35, "tasks": ["25.2", "25.4", "25.5"] },
    { "id": 36, "tasks": ["25.6", "25.7"] },
    { "id": 37, "tasks": ["25.8", "25.10"] },
    { "id": 38, "tasks": ["25.9", "25.11"] },
    { "id": 39, "tasks": ["26.1"] },
    { "id": 40, "tasks": ["26.2", "26.3", "26.4"] },
    { "id": 41, "tasks": ["27.1"] },
    { "id": 42, "tasks": ["27.2"] },
    { "id": 43, "tasks": ["28"] },
    { "id": 44, "tasks": ["40.1", "41.1", "41.2", "42.1", "43.1"] },
    { "id": 45, "tasks": ["40.2", "42.2", "43.2"] },
    { "id": 46, "tasks": ["40.3", "43.3", "44.1"] },
    { "id": 47, "tasks": ["40.4", "40.5", "44.2"] },
    { "id": 48, "tasks": ["45"] },
    { "id": 49, "tasks": ["46.1"] },
    { "id": 50, "tasks": ["46.2", "47.1"] },
    { "id": 51, "tasks": ["46.3", "46.4", "47.2"] },
    { "id": 52, "tasks": ["48.1"] },
    { "id": 53, "tasks": ["49"] },
    { "id": 54, "tasks": ["50.1", "51.1", "52.1", "52.2", "53.1"] },
    { "id": 55, "tasks": ["50.2", "51.2", "51.3", "52.3", "53.2"] },
    { "id": 56, "tasks": ["51.4", "52.4", "53.3"] },
    { "id": 57, "tasks": ["54"] },
    { "id": 58, "tasks": ["55.1", "56.1", "57.1", "58.1", "59.2"] },
    { "id": 59, "tasks": ["55.2", "56.2", "57.2", "58.2", "59.1"] },
    { "id": 60, "tasks": ["57.3"] },
    { "id": 61, "tasks": ["57.4"] },
    { "id": 62, "tasks": ["60"] },
    { "id": 63, "tasks": ["61.1", "61.2", "62.1", "63.1"] },
    { "id": 64, "tasks": ["62.2", "63.2", "63.3", "64.1"] },
    { "id": 65, "tasks": ["64.2", "64.3", "64.4"] },
    { "id": 66, "tasks": ["65.1", "65.2", "66.1"] },
    { "id": 67, "tasks": ["67"] },
    { "id": 68, "tasks": ["76.1", "77.1", "78.1"] },
    { "id": 69, "tasks": ["76.2", "77.2", "78.2"] },
    { "id": 70, "tasks": ["77.3"] },
    { "id": 71, "tasks": ["79"] },
    { "id": 72, "tasks": ["80"] },
    { "id": 73, "tasks": ["81.1"] },
    { "id": 74, "tasks": ["81.2", "81.3"] },
    { "id": 75, "tasks": ["81.4"] }
  ]
}
```
