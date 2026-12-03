# Design Document

## Overview

Embed Resurrection is a static, client-side web app plus two small satellite programs (a Node index builder and a serverless fetch proxy) that share a pure TypeScript core. The app lets a visitor paste a dead Trinket embed reference, looks up whether an archived copy exists in a prebuilt index, retrieves that archive through a pluggable adapter, extracts the lesson safely from the archived page, runs it in an isolated Skulpt sandbox, and produces a self-contained replacement link that needs no server.

Everything that can be a pure function — parsing, extraction, URL building, fragment encoding, index lookup, allow-listing — lives in `core/` with no DOM or network dependency, so it can be property-tested with fast-check and reused unmodified by the app, the proxy and the build script.

## Architecture

```mermaid
graph TD
    subgraph app [app/ - Vite web app]
        UI[ui/ paste box, results, provenance panel]
        Runner[runner/ Skulpt wrapper, editor, output, turtle]
        Adapters[adapters/ manual.ts, proxy.ts]
        RunnerHTML[runner.html - sandboxed iframe host]
    end
    subgraph proxy [proxy/ - serverless fetch proxy]
        Handler[src/handler.ts]
        Allow[src/allow.ts]
    end
    subgraph scripts [scripts/ - Node build]
        Build[build-index.ts]
        IA[ia-client.ts]
    end
    subgraph core [core/ - pure TypeScript, no DOM/network]
        ParseRefs[parse-refs.ts]
        Extract[extract.ts]
        Fragment[fragment.ts]
        Wayback[wayback-url.ts]
        AdapterIface[adapter.ts]
        IndexLookup[index-lookup.ts]
        Batch[batch.ts]
        Types[types.ts]
    end

    UI --> core
    Runner --> core
    Adapters --> core
    Handler --> Allow
    Allow --> Wayback
    Build --> IA
    Build --> core
    proxy --> core
    scripts --> core
```

**Dependency direction**: `app`, `proxy`, `scripts` depend on `core`. `core` depends on nothing outside itself (no DOM globals, no `fetch`, no Node `fs`/`http`). This lets `core`'s logic run identically in the browser, in the proxy's serverless runtime, and in the Node build script, and lets fast-check tests exercise it without any environment shims.

`app` is further split so that `ui/` and `runner/` only ever call into `core/` or `adapters/`; `adapters/` is the only place that touches `fetch`, `FileReader`, or clipboard APIs. `runner.html` is a second, separate HTML entry point (not part of the main single-page app) so the Skulpt sandbox can be hosted in a sandboxed iframe with its own origin-like isolation (see "Runner isolation" below).

## Data Models

All shared types live in `core/src/types.ts` with no DOM or network dependency, and are the vocabulary every other module (`adapter.ts`, `extract.ts`, `fragment.ts`, `index-lookup.ts`, `batch.ts`) builds on.

```ts
export type TypeSegment =
  | "python" | "python3" | "html" | "glowscript"
  | "blocks" | "pygame" | "music" | "java" | "R";

export interface EmbedReference {
  trinketId: string;                 // 10 or 12 lowercase hex chars
  typeSegment: TypeSegment | "unrecognized" | "unspecified";
  rawTypeSegment?: string;           // original text when unrecognized
  occurrenceCount: number;           // >= 1
  originalUrl?: string;              // present when parsed from a URL
}

export type ReferenceStatus = "recoverable" | "not captured" | "lookup unavailable";

export interface IndexEntry {
  trinketId: string;
  type: TypeSegment;
  newestCaptureTimestamp: string;    // 14 digits, as text
  originalUrl: string;
}

export interface LookupResult {
  reference: EmbedReference;
  status: ReferenceStatus;
  entry?: IndexEntry;                // present only when status === "recoverable"
}

export interface LessonFile {
  name: string;
  content: string;
}

export interface Lesson {
  files: LessonFile[];
  name: string;
  language: string;                  // Trinket's `lang` value
  lastUpdated?: string;              // ISO timestamp text as found in the capture, optional
  assetNames: string[];              // names of Trinket-hosted assets; never fetched, never recovered
}

export type ExtractionErrorKind =
  | "no-lesson-object" | "malformed-json" | "invalid-shape" | "truncated-input";

export interface ExtractionError {
  kind: ExtractionErrorKind;
  field?: string;                    // set for invalid-shape
  message: string;
}

export type ExtractionResult =
  | { ok: true; lesson: Lesson }
  | { ok: false; error: ExtractionError };
```

Relationships: an `EmbedReference` is resolved through `index-lookup.ts` into a `LookupResult`, whose `entry` (an `IndexEntry`) feeds `wayback-url.build` to form a capture URL; a successful `CaptureAdapter.fetchCapture` call yields capture text that `extract.ts` turns into a `Lesson` (or an `ExtractionError`); a `Lesson` plus its provenance (`newestCaptureTimestamp`, `originalUrl`) becomes a `FragmentPayload` (defined below, under Fragment_Codec) for the Replacement_URL; and one `LookupResult`/extraction outcome pair per reference becomes one `BatchRow` in a `BatchReport`.

## Components and Interfaces

### `core/src/adapter.ts` — CaptureAdapter interface

```ts
export interface CaptureFetchError {
  kind: "network-error" | "timeout" | "not-found" | "proxy-rejected";
  message: string;
}

export type CaptureResult =
  | { ok: true; text: string }
  | { ok: false; error: CaptureFetchError };

/**
 * Obtains the raw text of a Wayback capture for one recoverable Embed_Reference.
 * No implementation in core/: this is the seam app/adapters/ implements.
 * Must not depend on the DOM or on network APIs directly in core/ — only the
 * *type* lives here; manual.ts and proxy.ts in app/adapters/ implement it.
 */
export interface CaptureAdapter {
  readonly kind: "manual" | "proxy";
  fetchCapture(entry: IndexEntry): Promise<CaptureResult>;
}
```

`app/adapters/manual.ts` implements `CaptureAdapter` by resolving its promise only once the visitor has pasted text or dropped a file (it never calls `fetch`). `app/adapters/proxy.ts` implements it by calling `fetch` against the configured proxy URL built from `wayback-url.build(entry.newestCaptureTimestamp, entry.originalUrl)`. The Manual adapter is selected by default (Req 3.1); the Proxy adapter is offered only when a proxy URL is configured (Req 3.6), and the app falls back to Manual on proxy failure (Req 3.8). Addressing: the adapter sends `GET <VITE_PROXY_URL>?url=<encodeURIComponent(captureUrl)>`, and `proxy/src/handler.ts` must read the target from the `url` query parameter. Status mapping: 404 → `not-found`, 403/405 → `proxy-rejected`, other non-200 and thrown errors → `network-error`, abort on `PROXY_REQUEST_TIMEOUT_MS` (60 s, `core/src/limits.ts`) → `timeout`.

### `core/src/parse-refs.ts`

```ts
export function parseReferences(text: string): EmbedReference[];
export function formatReferences(refs: EmbedReference[]): string; // for the round-trip property
```

Recognizes three shapes in order of first appearance, de-duplicating by `(typeSegment-as-written, trinketId)` pair into `occurrenceCount`:
1. `http(s)://trinket.io/embed/<type>/<id>` optionally followed by `?...` or `#...`, optionally wrapped in `<iframe src="...">` or `[text](...)`.
2. A bare 10- or 12-hex-character run that is not part of a longer alphanumeric word (checked with word-boundary-style lookaround, not just regex `\b` since hex digits are word characters — surrounding characters must not be `[0-9a-f]` case-insensitively adjacent, and must not be flanked by other alphanumerics).
3. Unrecognized type segments are kept with `typeSegment: "unrecognized"` and `rawTypeSegment` set to the original text (Req 1.9).

### `core/src/extract.ts`

```ts
export function extractLesson(captureText: string): ExtractionResult;
export function wrapLessonInCapturePage(lesson: Lesson, provenance: {timestamp: string; originalUrl: string}): string; // test helper for the round-trip property
```

Observed capture page shape (seven real captures 2017-2025 plus one from 2024; the first design guessed this shape and was wrong, see `docs/pbt-findings.md`):

```html
<script>
  ...
  trinketObject = { "id": 1, "code": "...", "lang": "python", "name": "...", "description": null,
                    "shortCode": "<10 or 12 hex>", "lastUpdated": "<ISO>", "assets": [ {"id","name","url","thumbnail"} ],
                    "settings": { ... }, "_owner": {...}, "hash": "...", "snapshot": ..., "metrics": {...} };
  draftObject   = undefined;
  ...
</script>
```

The object is plain JSON written straight into the script. It is not HTML-entity-escaped as a whole. There is no `files` key. The marker occurs once; whitespace around `=` varies.

Algorithm:
1. Find each occurrence of the literal `trinketObject` that is followed by optional whitespace and `=`. None → `no-lesson-object`, with a message that also says that Wayback's own "page not available" page (HTTP 404, returned when the capture is requested without the exact original URL, query string included) has no lesson object.
2. After `=` and whitespace the next character must be `{`; the end of the text → `truncated-input`; any other character → `malformed-json`. This is slightly stricter than "the first `{` after the marker": nothing but whitespace may sit between `=` and the object, so an unrelated later `{` is never mistaken for the lesson.
3. Scan from that `{` to its matching `}`, tracking string literals and escapes, so `;`, `}` and `</script>` inside strings do not end the object. No regex to the next `;` or `</script>`. No end before the text ends → `truncated-input`.
4. `JSON.parse` the slice as written. **No entity decoding of the object.** Parse failure → `malformed-json`.
5. Validate: `code` string and `lang` string are required (`invalid-shape`, field named). `name` may be missing or null (becomes `""`), otherwise a string. `lastUpdated` may be missing or null (omitted), otherwise a string. `assets` may be missing or null, otherwise an array of objects; one asset name per entry (`""` when an entry has no string `name`, so the count stays honest). All other keys are ignored.
6. Decide the code variant (below) and build the `Lesson`. If several occurrences exist, the first that yields a lesson wins; otherwise the first error is returned.

`code` variants:
- **B (multi-file), tried first, strictly:** entity-decode `code` once (named subset `quot apos amp lt gt`, numeric; anything else left as written), `JSON.parse`, require a non-empty array in which every element has string `name` and string `content`. Success gives those files.
- **A (plain text), the fallback for any failure above:** `code` untouched is the content of one file named `main.py` for lang `python` and `python3` (the only observed case). For other languages the name is the placeholder `main.txt`, because no other language has been observed.

Ambiguity: a plain-text lesson whose entire source is a valid variant B array (for example `[{"name": "a.py", "content": "b"}]`) is read as variant B. This is accepted because no signal in the capture distinguishes the two, the text is a valid Python expression statement that does nothing when run, and a real lesson is very unlikely to consist of only that. A lesson that merely contains such text among other statements, or contains entity-like text, is not valid JSON as a whole and stays variant A, so its text is not decoded. Tests record this case (`tests/core/extract.regression.test.ts`) and the generators exclude such strings from variant A so the round-trip property stays well-defined (`decodeFilesVariant` is exported for that).

Assets: `url` points at Trinket's own storage, which is offline. The extractor only records names. The app shows "N assets were hosted by Trinket and are not recovered" with the names (`assetsNote` in `fidelity.ts`) and never requests the URLs. The fragment payload carries the asset names (see Fragment_Codec), so the runner page shows the same note.

Capture URLs: `wayback-url.build` takes the original URL exactly as stored in the index, including its query string (e.g. `?toggleCode=true`). The URL must never be rebuilt from the ID and type alone.

This is parsed as text throughout; nothing is ever passed to `eval`, `Function`, `innerHTML`, or an iframe `src` with archived content (Req 4.3, 13.9).

### `core/src/fragment.ts` — Fragment_Codec

```ts
export interface FragmentPayload {
  files: LessonFile[];
  name: string;
  language: string;
  lastUpdated?: string;
  captureTimestamp: string;   // for provenance, Req 8.6
  originalUrl: string;        // for provenance, Req 8.6
}

export type FragmentDecodeError =
  | { kind: "bad-version" }
  | { kind: "bad-base64url" }
  | { kind: "inflate-failed" }
  | { kind: "bad-json" }
  | { kind: "invalid-shape"; field?: string };

export function encodeFragment(payload: FragmentPayload): string;
export function decodeFragment(fragment: string): { ok: true; payload: FragmentPayload } | { ok: false; error: FragmentDecodeError };
export const FRAGMENT_LENGTH_LIMIT: number; // see "Length limit" below
```

**Scheme** (recorded in `docs/fragment-encoding.md`): JSON-serialize `FragmentPayload` as UTF-8 bytes → DEFLATE-compress (raw deflate, no gzip header, via a small pure-JS/WASM-free deflate implementation or the `zlib`-compatible `fflate` library's `deflateRaw`/`inflateRaw` — see "Dependency choice" below) → base64url-encode (RFC 4648 §5, no padding) → **prepend a single leading version byte, itself base64url-encoded as one extra leading character taken from a fixed small alphabet** so the decoder can tell encoding-scheme version 1 apart from any future version before attempting to inflate. Concretely: the first character of the fragment string is `'1'` for version 1; the decoder dispatches on that character and returns `bad-version` for anything else (Req 7.6, 7.10).

**Unicode / lone surrogates policy**: `FragmentPayload` is serialized through `JSON.stringify` / `TextEncoder`, both of which replace unpaired surrogates with U+FFFD when converting to UTF-8. To make the round-trip property exactly true for *all* `string` inputs including those containing lone surrogates, the encoder normalizes lone surrogates to U+FFFD **before** encoding, and the round-trip property is stated over strings already restricted to well-formed UTF-16 (fast-check's default string arbitrary) — the design explicitly does not promise an exact round trip for inputs containing unpaired surrogates; it promises no throw and a defined, documented lossy substitution. This is called out in the property below rather than silently assumed.

**Asset names in the payload**: `FragmentPayload` has optional `assetNames?: string[]` and `assetsOmitted?: number` so the runner page can show `assetsNote` (the extractor already records the names). Caps: at most 20 names (`MAX_ASSET_NAMES`), each truncated to 100 code points (`MAX_ASSET_NAME_LENGTH`); names beyond 20 are dropped and counted in `assetsOmitted` so the shown count stays true. Both fields are omitted when empty, so older fragments decode unchanged, and the decoder re-applies the caps. Measured cost: about 49 characters for 3 typical names, 1,264 for the 20 x 100 character worst case; `FRAGMENT_LENGTH_LIMIT` stays 8000.

**Length limit handling** (Req 7.8, 7.9, open point (c) for 2 s/5 MB/120 s and open point (d) for provenance fit): the limit is a configurable exported constant `FRAGMENT_LENGTH_LIMIT`, not a magic number inline. Design approach:
- A measurement step is added as part of implementation: a unit test encodes a representative range of fixture lessons (small single-file, multi-file, a worst-case lesson built from many near-duplicate large files) and records the resulting fragment lengths in `docs/fragment-encoding.md`, alongside the longest fragment length observed to still work when pasted into a real browser address bar across Chromium/Firefox/Safari (practical URL length ceilings are commonly cited around 32,000–65,000 characters depending on browser; the design picks a conservative constant below that ceiling once measured — initial placeholder value `FRAGMENT_LENGTH_LIMIT = 8000` characters, to be revised from the measurement step and documented with the measured number, not left as a guess in code).
- Provenance (`captureTimestamp`, `originalUrl`) is included in the same compressed payload (Req 8.6) rather than appended unencoded, so it is accounted for by the length check; `originalUrl` is typically short (one Trinket embed URL) so its contribution to the limit is bounded and documented alongside the measurement.
- When encoded length exceeds the limit, the app reports both numbers and does not offer that Replacement_URL as working (Req 7.8). When within the limit, the app still displays both numbers (Req 7.9) so the visitor can see headroom.

**Dependency choice**: use `fflate`'s `deflateRaw`/`inflateRaw` (small, zero-dependency, widely used, actively maintained) rather than hand-rolling DEFLATE, per the tech steering's "keep dependencies few; justify each addition" — this is the one addition justified by the fragment-encoding requirement itself.

### `core/src/wayback-url.ts`

```ts
export function build(timestamp: string, originalUrl: string): string;
export function validate(url: string): { ok: true } | { ok: false; reason: string };
```

`build` produces exactly `https://web.archive.org/web/<14-digit-timestamp>id_/<original-url>`. `validate` is the single source of truth used by both `proxy/src/allow.ts` (Req 12.7) and any UI link-building, checking: scheme is `https`, host is exactly `web.archive.org`, path matches `/web/<14 digits>id_/https://trinket.io/embed/...`, no userinfo, no explicit port.

### `core/src/index-lookup.ts`

```ts
export interface IndexManifest {
  shardPrefixes: string[];
  entryCount: number;
  buildDate: string;
}

export type ShardLoadResult =
  | { ok: true; entries: IndexEntry[] }
  | { ok: false };

export interface IndexSource {
  loadManifest(): Promise<{ ok: true; manifest: IndexManifest } | { ok: false }>;
  loadShard(prefix: string): Promise<ShardLoadResult>;
}

export function resolveReferences(
  refs: EmbedReference[],
  source: IndexSource,
): Promise<LookupResult[]>;
```

`IndexSource` is the seam the app implements with `fetch` against `app/public/index/manifest.json` and `app/public/index/<prefix>.json`; `resolveReferences` itself is pure given an `IndexSource` abstraction, so it can be property-tested with an in-memory fake that simulates manifest/shard failures.

**Lookup behavior on partial failure** (open point, Req 2.4/2.5): `resolveReferences` groups references by the ID prefix of their shard (first *N* hex characters — see shard sizing below), loads the manifest once, and loads only the distinct shards actually needed by the given references (not the whole index). If the manifest fails to load, every reference is marked `lookup unavailable` (Req 2.4) and no shard loads are attempted. If the manifest loads but a specific shard fails, only the references whose prefix maps to that shard are marked `lookup unavailable`; references whose shards loaded successfully resolve normally to `recoverable`/`not captured` (Req 2.5) — shard loads are independent promises, so one failure cannot abort the others.

### `core/src/batch.ts`

```ts
export interface BatchRow {
  typeSegment: EmbedReference["typeSegment"];
  trinketId: string;
  occurrenceCount: number;
  status: ReferenceStatus;
  extraction: "not-attempted" | "awaiting-capture" | ExtractionResult;
  replacementUrl?: string;
}

export interface BatchReport {
  rows: BatchRow[];
  revivedCount: number;      // X
  totalCount: number;        // Y
  summaryText: string;       // "X of Y revived"
}

export function buildBatchReport(rows: BatchRow[]): BatchReport;
export function summarize(revivedCount: number, totalCount: number): string;
```

`BatchReport` deliberately omits `LessonFile.content` from `BatchRow` (Req 9.7, 14.3) — only metadata and the already-encoded `replacementUrl` (which itself contains the lesson, but that is the visitor's own export, not server-held storage) appear in the serialized report.

## Index format (sharded capture index)

Goal: tens of thousands of entries, loadable fast in a browser, with graceful partial failure.

- **Manifest** `app/public/index/manifest.json`: `{ "shardPrefixes": string[], "entryCount": number, "buildDate": string }`. One small file (~a few KB for a few thousand prefixes), always loaded first.
- **Sharding key**: the first **2 hex characters** of the Trinket_ID (256 possible prefixes, `00`–`ff`). This bounds shard count to ≤256 regardless of index size and keeps each shard small even if the index grows well past today's known 4,536-file sample.
- **Shard file** `app/public/index/<prefix>.json`, one per prefix actually populated (empty prefixes are omitted from `shardPrefixes` and never requested). **Compact entry encoding**: each shard is a flat JSON array of 4-tuples rather than an array of objects, to cut repeated key overhead:
  ```json
  [["007ce36640", "python", "20240115093000", "https://trinket.io/embed/python/007ce36640"], ...]
  ```
  (`[trinketId, type, newestCaptureTimestamp, originalUrl]`). A 12-char ID + type + 14-digit timestamp + a ~60-character URL is roughly 100–120 bytes per tuple as JSON array text; at the sampled 22% hit rate against the known 4,536-file corpus this is at most a few thousand entries overall today, i.e. each of the 256 shards holds on the order of tens of entries and a few KB — well within a single fast fetch. Even a corpus two orders of magnitude larger (hundreds of thousands of entries) distributes evenly across 256 shards at a few hundred KB per shard at the 2-hex-prefix granularity, which still loads quickly; the design only ever fetches the shards actually needed for the pasted references, not the whole index, so total transfer scales with the number of distinct IDs pasted, not with index size.
- **Lookup failure isolation**: see `index-lookup.ts` above — manifest failure is global `lookup unavailable`; a shard failure is scoped to just the references whose 2-hex prefix maps to that shard (Req 2.4, 2.5).

## Fragment encoding scheme (summary table for `docs/`)

| Byte/char position | Content |
|---|---|
| 1 | Version character (`'1'` for v1; future versions get `'2'`, etc.) |
| 2.. | base64url (no padding) of raw-deflate of UTF-8 JSON of `FragmentPayload` |

`FragmentPayload` fields: `files` (name+content pairs), `name`, `language`, `lastUpdated?`, `captureTimestamp`, `originalUrl` — the last two exist purely so the Runner can render the Provenance_Panel from the fragment alone with no network call (Req 7.2, 8.6).

## Runner isolation

**Decision: sandboxed iframe, not a Web Worker.** Rationale:
- Skulpt's `turtle` module draws to a `<canvas>` element and Skulpt's `input()` support expects synchronous-looking DOM interaction (a modal-style prompt) — both need DOM access, which a Worker does not have. Reimplementing canvas drawing and prompt handling via `OffscreenCanvas`/`postMessage` plumbing for a Worker is substantially more complex than the existing DOM-based Skulpt usage pattern, with no isolation benefit worth that cost here, since Skulpt already runs interpreted Python entirely in JS and cannot itself call out to real browser JS APIs the host page doesn't deliberately expose.
- `runner.html` is a **separate static HTML document**, loaded into an `<iframe>` by the main app, with the `sandbox` attribute set to `allow-scripts` **only** — explicitly **without** `allow-same-origin`. Omitting `allow-same-origin` together with including `allow-scripts` forces the iframe's effective origin to be a unique opaque origin, so even though Skulpt (a trusted first-party static asset) runs inside it, that frame cannot read or write the parent document, cannot access the parent's cookies/storage, and the parent cannot reach into it except via `postMessage`. This is the standard "run less-trusted script but still let it execute" sandbox pattern recommended for this exact combination of constraints.
- The lesson's *source code* the Runner executes is never archived HTML/JS — it is plain Python text already extracted and type-checked by `extract.ts`/`fragment.ts` before it ever reaches `runner.html`. The sandbox exists as defense in depth around Skulpt's execution and around any lesson Python code that might (via a Skulpt bug) escape the interpreter, not because the lesson code itself is treated as trusted.
- **Stop control**: terminating a runaway Skulpt program cannot generally interrupt synchronous JS execution from outside that same JS context. Because the sandbox is a separate iframe (a separate browsing context with its own event loop), the Stop control is implemented as **iframe reload**: the parent calls `iframe.src = iframe.src` (or rebuilds the `src`) to force the browsing context to tear down and reload `runner.html` from scratch, which synchronously abandons any in-progress Skulpt execution loop. This reliably meets the 2-second bound (Req 5.4) because a navigation/reload is not blocked by the busy script running inside that frame — it is the *browser*, not the busy script, that tears the context down.
- **`input()`**: Skulpt's `Sk.configure({ inputfun: ... })` hook is wired to a small modal-like prompt rendered inside `runner.html` (same document, so no cross-frame messaging needed for this interaction); the returned promise resolves when the visitor submits the prompt.
- **turtle canvas**: Skulpt's turtle graphics target a `<canvas>` already present in `runner.html`, configured via `Sk.TurtleGraphics.target`.
- **Line-numbered errors**: Skulpt exceptions carry `traceback` entries with `lineno` and `filename`; the Runner reads the innermost frame referring to the lesson's main file and highlights that line in the CodeMirror/editor instance and reports type + message + file + line (Req 5.7, 5.8).
- **Static Skulpt loading**: `runner.html` references `vendor/skulpt/skulpt.min.js` and `vendor/skulpt/skulpt-stdlib.js` with plain relative `<script src>` tags copied into `app/public/vendor/skulpt/` at build time (no CDN URL anywhere in the shipped app), satisfying Req 5.11 and the tech steering's "no CDN dependence at runtime."

## Error taxonomy

One discriminated-union error type per boundary, all defined in `core/src/types.ts` / the owning module, all returned values (never thrown) from the pure core functions:

| Boundary | Type | Kinds |
|---|---|---|
| Reference parsing | — (never fails; returns `[]` when nothing found) | n/a |
| Index lookup | `ReferenceStatus` (not an error type, but the failure channel) | `"lookup unavailable"` |
| Capture adapter | `CaptureFetchError` | `network-error`, `timeout`, `not-found`, `proxy-rejected` |
| Extraction | `ExtractionError` | `no-lesson-object`, `malformed-json`, `invalid-shape` (+field), `truncated-input` |
| Fragment decode | `FragmentDecodeError` | `bad-version`, `bad-base64url`, `inflate-failed`, `bad-json`, `invalid-shape` (+field) |
| Runner | (surfaced as text, not a typed core error — Skulpt's own exception object is translated to `{type, message, file, line}`) | n/a |
| Proxy allow-list | HTTP status only (403/405/502), per Req 12 | n/a |

Every one of these is a closed, documented set rather than a free-text message, so the UI layer can switch on `kind` to pick user-facing copy (Req 4.8, 7.10) without string matching.

## Fidelity classification per lesson type

Driven purely by `Lesson.language` / the resolved `TypeSegment`, computed by a small pure function `classifyFidelity(type: TypeSegment): FidelityNote` in `core/`:

| Type | Runner behavior | Fidelity_Note text (Req 6.2–6.4) |
|---|---|---|
| `python` | Run control offered, executes in Skulpt | "This type ran in the browser on Skulpt originally; fidelity for this lesson is not verified until it is run." |
| `python3` | Run control offered, executes in Skulpt (browser runtime) | "This type originally ran on a server; its fidelity in this browser runtime is unknown." |
| any other recognized type (`html`, `glowscript`, `blocks`, `pygame`, `music`, `java`, `R`) or `unrecognized` | No Run control; files shown read-only | "The Runner does not support this type; files are shown as read-only text." |

Two further per-lesson notes come from the extracted lesson, not from its type. Assets: `assetsNote(names)` gives "N assets were hosted by Trinket and are not recovered" plus names (Req 6.10). `sense_hat`: it is in `SKULPT_MISSING_MODULES`, so `missingModulesNote` names it and adds that Trinket's Sense HAT emulator is not available here (Req 6.11).

If a Skulpt import error occurs for either `python` or `python3`, the Runner appends to the Fidelity_Note that the failure "comes from the browser runtime and not necessarily from the original lesson" (Req 6.6), naming the missing module both before attempting a run (static scan of `import` statements, best-effort) and after (from the caught exception) per Req 6.5.

## Open points resolved

**(a) CDX query per type segment.** The tech steering's CDX shape (`url=trinket.io/embed/python/&matchType=prefix&...`) is a **template**, not the literal query. `scripts/build-index.ts` iterates once per recognized `TypeSegment` (`python`, `python3`, `html`, `glowscript`, `blocks`, `pygame`, `music`, `java`, `R`), substituting `url=trinket.io/embed/<type>/` each time, still obeying all politeness rules globally (the 2-concurrent cap and backoff apply across all in-flight requests for all type queries combined, not per type — `ia-client.ts` holds one shared queue/semaphore used by every call `build-index.ts` makes regardless of which type it's currently paginating). Each type's pagination loop runs to completion (next `page` until an empty page) before or interleaved with the next type's, subject only to the shared concurrency cap. This is documented in `docs/index-format.md` alongside the manifest/shard layout.

**(b) Fixture marker convention (Req 14.5).** Every fixture file under `tests/fixtures/` that embeds a `trinketObject` MUST include a top-level `"__fixture": true` field inside the lesson JSON object that `wrapLessonInCapturePage` writes (an extra key, ignored by the extractor) (set automatically by the fixture-building test helper, never by hand). A repository test (`tests/fixtures/marker.test.ts`) scans every file under `tests/fixtures/` and every shard file under `app/public/index/` for the literal text `trinketObject`; if found, it locates the object with the same string-aware scan as the extractor (the object is unescaped JSON, so no entity decoding) and `JSON.parse`s it and fails the test if `__fixture` is not `true`. Since `app/public/index/` shards are pure location tuples and never contain the string `trinketObject` at all, this test also doubles as a check that the index never accidentally grows lesson content.

**(c) Placeholder limits.** `5 MB` drop cap, `2 s` stop time, and `120 s` CDX timeout are each defined as a single named, exported constant (`MANUAL_DROP_MAX_BYTES`, `RUNNER_STOP_TIMEOUT_MS`, `CDX_REQUEST_TIMEOUT_MS`) placed next to the code that enforces them (`app/adapters/manual.ts`, `app/runner/*`, `scripts/ia-client.ts` respectively) and re-exported from a small `core/src/limits.ts` so tests and docs reference the same values rather than duplicating literals. They are treated as provisional: `RUNNER_STOP_TIMEOUT_MS` is verified by an example test against representative busy-loop and infinite-turtle-draw fixtures; the other two are policy values from the requirements/steering documents and are not expected to change without a steering update.

**(d) Provenance fit within the fragment length limit.** Addressed above under "Length limit handling": provenance (`captureTimestamp`, `originalUrl`) is part of the compressed `FragmentPayload`, not an unencoded add-on, so the measurement step (encoding representative fixture lessons end-to-end including provenance fields) produces the real number that sets `FRAGMENT_LENGTH_LIMIT`, instead of computing a lesson-only limit and discovering provenance pushes it over later.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Embed reference round trip

For any list of distinct `EmbedReference` values, formatting them into text with `formatReferences` and then parsing that text with `parseReferences` returns an equivalent list (same type segments, IDs and occurrence counts, in the same order).

**Validates: Requirements 1.5, 1.13**

### Property 2: Reference parser finds every embedded reference and invents none

For any text assembled by inserting a known set of valid embed URLs, bare IDs and unrecognized-type URLs at random positions inside random filler text (including filler that itself contains hex-looking runs of the wrong length, or hex runs embedded in longer alphanumeric words), `parseReferences` returns exactly the inserted references (by type-segment/ID pair) and no additional reference derived from the filler.

**Validates: Requirements 1.1, 1.4, 1.7, 1.9, 1.11**

### Property 3: URL variations collapse to the same reference

For any valid embed URL, varying its scheme (`http`/`https`) and appending an arbitrary query string and/or fragment, or wrapping it in `<iframe src="...">` or Markdown link syntax, yields the same `(typeSegment, trinketId)` pair as the bare canonical URL.

**Validates: Requirements 1.2, 1.3, 1.7**

### Property 4: Duplicate references are counted, not multiplied

For any `(typeSegment, trinketId)` pair repeated N times (N ≥ 1) within text that also contains other distinct pairs, `parseReferences` returns exactly one `EmbedReference` for that pair with `occurrenceCount === N`, and the total number of distinct references returned equals the number of distinct pairs present.

**Validates: Requirements 1.5, 1.6**

### Property 5: Reference parser never throws

For any arbitrary string, `parseReferences` returns an array (possibly empty) and does not throw.

**Validates: Requirements 1.10, 1.12**

### Property 6: Index lookup assigns exactly one status, and it is the right one

For any `EmbedReference` and any simulated `IndexSource` (manifest present/absent, needed shard present/absent, shard entry present/absent/type-mismatched), `resolveReferences` assigns exactly one `ReferenceStatus`, and that status is: `lookup unavailable` when the manifest fails or the needed shard fails; `recoverable` when the shard loads and contains a matching-type entry for the ID; `not captured` when the shard loads but has no entry, or has an entry whose type conflicts with the reference's specified type.

**Validates: Requirements 2.1, 2.2, 2.3, 2.6, 2.7, 2.12**

### Property 7: Shard failure isolation

For any set of references spread across multiple shard prefixes where the manifest loads but exactly one shard fails, references mapped to the failed shard are `lookup unavailable` and every reference mapped to a successfully loaded shard resolves normally (not `lookup unavailable`).

**Validates: Requirements 2.4, 2.5**

### Property 8: Wayback URL build/validate round trip

For any syntactically valid 14-digit timestamp and any `originalUrl` under `https://trinket.io/embed/`, `validate(build(timestamp, originalUrl))` accepts the built URL, and for any string that does not match the exact `https://web.archive.org/web/<14 digits>id_/https://trinket.io/embed/...` shape (wrong host, wrong path shape, non-14-digit timestamp, missing `id_`, non-`trinket.io` inner host, extra userinfo or port, non-`https` scheme), `validate` rejects it.

**Validates: Requirements 3.9, 12.1, 12.3, 12.4**

### Property 9: Extractor never throws

For any arbitrary string given to `extractLesson`, the function returns either `{ok: true, lesson}` or `{ok: false, error}` and never throws.

**Validates: Requirements 4.13**

### Property 10: Extraction round trip

For any valid `Lesson` of either code variant, written by `wrapLessonInCapturePage` in the observed layout (the object as plain JSON inside a `<script>`, `trinketObject` followed by `=` with varying whitespace, then further assignments such as `draftObject   = undefined;`, the real key set with invented values, and `lesson.assetNames` as `assets`), `extractLesson` returns `{ok: true, lesson}` deep-equal to the original. Generators cover: variant A (single `main.py`, never a string that variant B would claim) and variant B (1 to 4 named files, any language string); content containing entity-like text, quotes, backslashes, braces, semicolons, `</script>` raw and as `<\/script>` and `\u003c`, text that looks like `trinketObject = {`, and non-ASCII; the object written with `JSON.stringify`, with `</` as `<\/`, or with every `<` as `\u003c`; optional `lastUpdated`; zero to three assets.

**Validates: Requirements 4.1, 4.2, 4.9, 4.10, 4.11, 4.12, 4.14**

### Property 20: Plain-text code is returned untouched

For any variant A lesson whose content is built from entity-like pieces (`&lt;`, `&quot;`, `&#39;`, `&amp;`, `&amp;lt;`, `&#x41;`) that variant B does not claim, the extracted file content is identical to the written content: entities are not decoded.

**Validates: Requirements 4.10**

### Property 11: Truncation always produces an error, never a false success

For any valid capture-shaped page text produced by `wrapLessonInCapturePage`, (either variant) cutting the text at any position strictly before the end of the embedded JSON object, the closing brace included, causes `extractLesson` to return `{ok: false, error}` (never `{ok: true, ...}` and never a throw).

**Validates: Requirements 4.7, 4.15**

### Property 12: Missing marker and malformed JSON are classified correctly

For any text constructed to contain no occurrence of the literal `trinketObject`, `extractLesson` returns kind `no-lesson-object`. For any text containing the marker followed by `=` and a balanced `{...}` that is not valid JSON, `extractLesson` returns kind `malformed-json`.

**Validates: Requirements 4.4, 4.5**

### Property 13: Fragment round trip for well-formed Unicode payloads

For any `FragmentPayload` whose string fields are composed of well-formed UTF-16 (fast-check's default string/unicodeString arbitraries, which exclude lone surrogates), `decodeFragment(encodeFragment(payload))` returns `{ok: true, payload}` with `payload` deep-equal to the original. Lone surrogates are explicitly out of scope for exact round-tripping: the encoder normalizes them to U+FFFD before compressing, a behavior documented rather than tested for equality.

**Validates: Requirements 7.11, 8.6**

### Property 14: Encoded fragment is always URL-safe

For any `FragmentPayload`, every character of `encodeFragment(payload)` is drawn from the URL-safe alphabet (`A`–`Z`, `a`–`z`, `0`–`9`, `-`, `_`) plus the single leading version character.

**Validates: Requirements 7.7**

### Property 15: Encoder never throws; decoder never throws and always returns a typed result

For any `FragmentPayload` within the type (arbitrary strings, arbitrary file lists including empty), `encodeFragment` completes without throwing. For any arbitrary string given to `decodeFragment`, including strings that are not output of `encodeFragment`, the function returns either `{ok: true, payload}` or `{ok: false, error}` and never throws.

**Validates: Requirements 7.10, 7.12, 7.13**

### Property 16: Allow-list accepts exactly the capture URL shape

For any URL built by `wayback-url.build` from a valid timestamp and an original URL under `trinket.io/embed/`, the proxy's allow-list accepts it. For any string that varies the host, the path shape, the timestamp digit count, the `id_` flag, the inner URL's host, the scheme, or adds userinfo or a port, the allow-list rejects it. For any arbitrary string, the allow-list returns accept or reject and never throws.

**Validates: Requirements 12.1, 12.2, 12.3, 12.4, 12.9, 12.10**

### Property 17: Batch status counts are consistent

For any batch of `LookupResult`s turned into `BatchRow`s, the counts of `recoverable`, `not captured` and `lookup unavailable` rows sum to the total row count Y, and the number of rows whose `extraction` is a successful `ExtractionResult` (X, used in the "X of Y revived" summary) is less than or equal to the number of `recoverable` rows.

**Validates: Requirements 9.2, 9.8, 9.9**

### Property 18: Batch report round trip

For any `BatchReport` value, `JSON.parse(JSON.stringify(report))` is deep-equal to `report`.

**Validates: Requirements 9.10**

### Property 19: One failing capture does not block the rest of a batch

For any batch of references where exactly one reference's supplied capture text causes `extractLesson` to return an error, every other reference in the batch still reaches its own correct extraction outcome (success or its own independent error), and the failing reference's error is reported without aborting batch processing.

**Validates: Requirements 9.6**

### Reflection on property redundancy

Reviewed all properties above for redundancy before finalizing:
- Req 4.1, 4.2, 4.9, 4.10, 4.11, 4.12 and 4.14 were all individually "testable" in prework but are fully subsumed by the single round-trip Property 10 (if the round trip holds, fields are present, correctly typed, and escape sequences survive exactly) — kept as one property instead of four.
- Req 4.7 and 4.15 (truncation) were merged into one property (Property 11) since they describe the same behavior at "any cut point," not two separate behaviors.
- Req 2.1 and 2.12 both state the "exactly one status" invariant — merged into Property 6 rather than duplicated.
- Req 7.1, 7.2 (encode/build and decode/load) and 7.10, 7.11 were consolidated: the encode-then-decode round trip (Property 13) already implies that encoding succeeds and decoding recovers the payload; the "never throws" half was split out separately (Property 15) because it is a distinct universal claim (holds even for inputs that are *not* valid encoder output, which the round-trip property by construction never generates).
- Req 8.6 (provenance fields survive) was folded into Property 13 rather than given its own property, since provenance fields are ordinary fields of `FragmentPayload` and the round trip already covers them.
- Req 12.1, 12.2, 12.3, 12.4 (various specific rejection shapes) were combined into one property (Property 16) with multiple generator branches rather than four near-identical properties, per the "combine into one more comprehensive property" guidance.

## Error Handling

All `core/` functions use the result-type pattern above (`{ok: true, ...} | {ok: false, error}`) instead of throwing, so every call site in `app/`, `proxy/`, and `scripts/` is required by the type system to handle both branches. The only place exceptions are caught rather than avoided by design is at the outermost boundary of each environment:
- `app/adapters/*`: wraps `fetch`/`FileReader` calls in try/catch and converts any thrown error into a `CaptureFetchError`.
- `proxy/src/handler.ts`: wraps the upstream `fetch` to Wayback and converts failures/redirects into HTTP 502, and allow-list rejections into HTTP 403, per Req 12.
- `scripts/ia-client.ts`: wraps each HTTP request, classifying 503/504 as retryable and anything else as a terminal failure reported with the URL and status (Req 11.5).
- `runner/`: wraps the Skulpt execution call; any exception Skulpt itself throws (as opposed to a Python-level exception it reports through its own error channel) is caught and shown as a generic runner error rather than crashing the host page.

User-facing copy is derived from the `kind` discriminant of each typed error, giving one documented message per kind (Req 4.8, 6.7, 6.8, 7.10, 9.6) rather than surfacing raw messages from `JSON.parse`, `fetch`, or Skulpt.

## Testing Strategy

**Property tests** (`tests/core/*.property.test.ts`, fast-check): one test per Correctness Property above, each using fast-check arbitrary generators to build the inputs described (random `EmbedReference` lists, random capture-shaped text with controlled truncation points, random `FragmentPayload` values, random URL variants, random `IndexSource` fakes, random batches). Each test:
- Runs a minimum of 100 iterations (`numRuns: 100` or higher in `fc.assert`'s parameters; parser and allow-list properties use `numRuns: 500` given how cheap each run is and how important edge-case coverage is for those two).
- Is tagged in a comment with **Feature: embed-resurrection, Property N: \<property text\>** immediately above the `fc.assert` call, referencing the numbering in this document.
- Lets fast-check's default seed behavior stand (no fixed seed) for normal CI runs, but on failure fast-check prints the failing seed and path; that seed is pasted into a one-off `fc.assert(..., {seed, path})` locally to reproduce, and if the failure reveals a genuine bug the minimal counterexample is captured as a permanent unit test in the same file. CI output is configured to always print the seed/path (`fc.assert(property, {numRuns: 100, verbose: true})`) so a CI-only failure is reproducible without re-running CI.

**Unit/example tests** (`tests/core/*.test.ts`, `tests/proxy/*.test.ts`, `tests/scripts/*.test.ts`): targeted at behavior that is not a universal property —
- UI copy/content checks (Req 2.9, 6.2–6.4, 6.7, 6.8, 8.1–8.5, 8.7) against fixed example `Lesson`/`IndexEntry` values for each of the small enumerated type set.
- Fixture-marker repository check (Req 14.5) — one test scanning `tests/fixtures/` and `app/public/index/` for unmarked `trinketObject` occurrences.
- Timed Stop-control check (Req 5.4) against 2–3 representative busy-loop/infinite-draw fixtures, asserting termination within `RUNNER_STOP_TIMEOUT_MS`.
- IA client politeness (Req 11.1, 11.3, 11.6–11.9): mocked-network tests verifying the User-Agent header, concurrency cap of 2, cache-hit avoiding a second request, and a pure-function test of the backoff delay calculator across synthetic failure-count sequences (this one is actually a small property test per the backoff-schedule claim, kept with the other property tests).
- Proxy handler HTTP-status and CORS-header checks (Req 12.6, 12.8) with a handful of accepted/rejected example requests, layered on top of the shared allow-list property test.
- Index builder pure-logic unit tests: "keep newest capture per ID" dedup (Req 10.5) as a small property test over synthetic CDX rows; manifest/shard writer correctness as example tests over a small synthetic row set, checked against the documented index format.
- Clipboard copy and fallback-field behavior (Req 7.4, 7.5) with a mocked Clipboard API, success and unavailable cases.

**Fixtures** (`tests/fixtures/`): lessons written specifically for this project (never real Trinket content), each wrapped in the `trinketObject` page shape via `wrapLessonInCapturePage` and marked `"__fixture": true` as required by the marker convention above. These back both the example tests and the round-trip property tests' example-based regression cases (minimal counterexamples fast-check finds are added here too).

**End-to-end check** (`tests/e2e/`, run via `npm run test:e2e`, kept separate from `npm test` per the tech steering): one browser test that pastes a known fixture embed reference into the app, supplies the matching fixture capture text through the Manual adapter, confirms the lesson extracts and the Run control executes it in the Runner producing expected output, and confirms a Replacement_URL is produced and that opening it in a fresh page load (simulating the teacher's pasted replacement) reproduces the same lesson without any network request for lesson data (Req 15.4, 7.2).
