# Design Document

## Overview

Afterclass is a static, client-side web app plus two small satellite programs (a Node index builder and a serverless fetch proxy) that share a pure TypeScript core. The app lets a visitor paste a dead Trinket embed reference, looks up whether an archived copy exists in a prebuilt index, retrieves that archive through a pluggable adapter, extracts the lesson safely from the archived page, runs it in an isolated Skulpt sandbox, and produces a self-contained replacement link that needs no server.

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

**Runtime fidelity additions** (Requirements 16-21, detailed in their own section below): `core/src/fidelity.ts` gains `classifyLessonFidelity` (the lesson-aware `Fidelity_Classifier`) and `AssetReference`/asset-availability support alongside the existing `classifyFidelity`; `core/src/wayback-url.ts` gains `buildAssetImageUrl` for the `im_/` archived-image shape; `core/src/types.ts` gains `AssetReference` and the two new optional `FragmentPayload` fields; `app/src/runner/sense-hat.ts` is a new module implementing the Sense HAT shim registered with whichever Skulpt engine is running; `app/csp.ts` gains `buildRunnerCsp` for `runner.html`'s own policy; and a possible second vendored engine lives at `app/public/vendor/skulpt-dist/` (plus `app/public/vendor/processing-sk/` if adopted) alongside the existing `app/public/vendor/skulpt/`, selected per lesson by the `EngineChoice` map in `fidelity.ts`. All of this still obeys the existing dependency direction: the Sense HAT shim and the Processing canvas are `app/`-side DOM code calling into `core/`'s pure classification and URL-building functions, never the reverse.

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
`code` is entity-escaped in both variants (corrected after a wider sample: 62 real captures, 58 arrays and 4 single files; two of the four held `&#39;` where Python needs quotes and none held a raw quote or angle bracket). The extractor decodes first, then decides:
- **Decode, one level:** `unescapeHtmlEntities` (named subset `quot apos amp lt gt`, numeric; anything else left as written). A double-escaped source keeps one level of entities visible, a partly escaped source decodes to its intended characters, and an `&` that starts no known entity stays. No second pass, since a lesson that really holds `&quot;` is written the same way once escaped.
- **B (multi-file):** the decoded text parses as a non-empty array in which every element has string `name` and string `content` (`parseFilesArray`). Success gives those files.
- **A (plain text), the fallback:** the decoded text is the content of one file named `main.py` for lang `python` and `python3` (the only observed case). For other languages the name is the placeholder `main.txt`.

Ambiguity: a plain-text lesson whose entire source is a valid variant B array (for example `[{"name": "a.py", "content": "b"}]`) is read as variant B. This is accepted because no signal in the capture distinguishes the two, the text is a valid Python expression statement that does nothing when run, and a real lesson is very unlikely to consist of only that. A lesson that merely contains such text among other statements is not valid JSON as a whole and stays variant A. Tests record this case (`tests/core/extract.regression.test.ts`) and the generators exclude such sources from variant A so the round-trip property stays well-defined (`parseFilesArray` is exported for that). The generators write variant A entity-escaped, with an option for escaping twice or not at all.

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
  readCount: number;         // R (rows read from a capture), classCounts per class beside it
  totalCount: number;        // Y
  summaryText: string;       // "R of T read from a capture (a runs here, ...)" since Req 34
}

export function buildBatchReport(rows: BatchRow[]): BatchReport;
export function summarize(readCount: number, totalCount: number, counts?: ClassCounts): string;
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

## Runtime fidelity (Requirements 16-21)

This section covers measurement-driven engine selection, the Sense HAT emulator, Processing support, archived image assets, and the classifier-vs-browser agreement check. It extends — and never contradicts — the Capture_Page_Shape, Fragment_Codec, fidelity classification and sandbox design above. Everything in this section stays within the hard rules: no real Trinket lesson code in the repository, no accounts, no tracking, nothing claimed that was not measured.

### Engine selection (Req 16)

**What is measured, outside this design.** A check outside the repository already ran 7 real recovered `python` lessons on the Stock_Engine (Skulpt 1.2.0) in headless Chromium: 2 finished with a turtle canvas, 1 drew then failed with `ValueError: bad color sequence` (but ran to completion on Trinket's own fork), 1 failed with `TypeError: addshape() takes 1 positional argument but 2 were given`, 1 failed with `Processing module: Canvas element not specified`, 2 failed with `ImportError: No module named sense_hat`. The Fork_Engine (`trinketapp/skulpt-dist` 0.11.1.34, per Trinket's own `COMPONENTS.md` — repository CC0-1.0, the fork's own `bower.json` licence MIT) accepted `addshape(name, image)` and rejected a non-ASCII string literal with `SyntaxError: invalid string (possibly contains a unicode character)`. `COMPONENTS.md` also documents `trinketapp/processing.sk` (a Skulpt extension `.sk` module, not a separate JS library) as the Processing support layer loaded alongside Skulpt for `/embed/python` pages that `import processing`, and lists `trinketapp/pygame.sk` similarly for pygame — confirming Processing is implemented as a Skulpt-level Python module, not a DOM library, which is why the Runner's job for Processing is almost entirely "supply the canvas and the mouse/keyboard glue Skulpt's `processing.sk` expects," not "run a separate JS graphics engine" (see "Processing canvas" below).

**Fixture matrix, not lesson content.** Fidelity_Fixtures live under `tests/fixtures/runtime/` and are written for this project (marked `"__fixture": true` as required by the existing convention), one fixture per construct named in Req 16.1:

| Fixture | Construct |
|---|---|
| `turtle-color-form.py` | the turtle colour argument form the Fork_Engine accepts and the Stock_Engine rejects (exact form confirmed by the outside check and recorded in `docs/runtime-fidelity.md`, not guessed here) |
| `addshape-image.py` | `addshape(name, image)` with an image argument |
| `turtle-handlers.py` | turtle `onclick` and `onkey` handlers |
| `processing-sketch.py` | a `processing` sketch with `setup`, `draw` and a mouse handler |
| `emoji-print.py` | a printed string literal containing an emoji, under Python 2 string semantics |
| `sensehat-basic.py` | `SenseHat()`, `clear()`, `get_temperature_from_pressure()`, one LED matrix call |

**`docs/runtime-fidelity.md` structure.** One Engine_Table row per `(fixture, engine)` pair: fixture name, engine name + version, Observed_Result (`finished normally` / `finished with a failure` + error type/message / `did not finish`), run date. Below the table, one line per fixture stating the chosen engine for that construct and citing the row. Req 16.5's regression rule is literal: if a table row shows the Fork_Engine failing a fixture the Stock_Engine's row shows passing, the doc must either keep the Stock_Engine for that specific construct or write down why the Fork_Engine is used anyway — this is a document-writing rule enforced by review, not by a test, since "why" is prose.

**Per-feature engine choice.** `Engine_Choice` is not a single global switch; it is a lookup from construct/lesson-type to engine, expressed in `core/src/fidelity.ts` as a small pure map (e.g. `{ default: "stock", turtleColorFormA: "fork" }`) consulted by both the classifier and the Runner. This directly satisfies Req 16.8 (the Runner shows the selected engine's name and version in the Fidelity_Note) without hard-coding "always use the fork" or "always use stock" — the Engine_Table, not a preference, drives the map's contents.

**Vendoring the Fork_Engine, if adopted for any construct.** Same pattern already used for Skulpt 1.2.0: files copied into `app/public/vendor/skulpt-dist/` (kept separate from `app/public/vendor/skulpt/` so both can ship side by side when the per-construct map calls for either), no CDN reference, licence text and the exact source revision (`trinketapp/skulpt-dist` tag/commit `0.11.1.34`) recorded in `THIRD_PARTY_NOTICES.md` in the same entry shape used for stock Skulpt. `trinketapp/processing.sk` is vendored the same way under `app/public/vendor/processing-sk/` only if a construct's engine choice needs it (i.e., only if Processing support is provided at all — see below).

**No regression on existing Runner behavior.** Whichever engine(s) ship, Req 16.7 requires that multi-file imports between Lesson files, `open()` of Lesson files, `input()` prompting, the Stop control, execution inside the sandboxed iframe, and the absence of third-party requests by default keep working exactly as Requirements 5 and 15 already specify. This is not new behavior to design: it means the existing Requirement 5 unit/example tests (editor, Stop-timing, `input()`, sandbox attributes, no third-party requests) are parameterized to run once per shipped engine rather than assumed to hold only for Skulpt 1.2.0. No new property is written for this — it is regression coverage of Properties and tests that already exist, just run again per engine.

### Sense HAT emulator (Req 17)

Trinket's own emulator (confirmed by the Raspberry Pi Foundation's own documentation of it, e.g. the Astro Pi guide's description of "a Sense HAT emulator" usable "when your Sense HAT is not available," at `raspberrypilearning/astro-pi-guide`) is a JS implementation of the `sense_hat` Python module backing an on-page 8x8 LED matrix and fixed sensor readings — not a `.sk` Skulpt-extension module like `processing.sk`, because `COMPONENTS.md` does not list a `sense_hat.sk`, consistent with the outside check's own finding that both Stock_Engine runs of a `sense_hat` lesson failed with `ImportError: No module named sense_hat`: neither Skulpt engine ships it, so the App must supply the module itself.

`app/src/runner/sense-hat.ts` implements this as a small Sk-module shim registered with Skulpt (the same mechanism Skulpt itself uses for its own built-in modules), independent of which Python engine is selected:

- **Supported calls**, recorded verbatim in `docs/runtime-fidelity.md` (Req 17.3): `SenseHat()`, `clear()`, `set_pixel`, `get_pixel`, `set_pixels`, `get_pixels`, `show_message`, `show_letter`, `get_temperature`, `get_temperature_from_pressure`, `get_humidity`, `get_pressure`.
- **Fixed Emulated_Values** (Req 17.4): a constant readings table in `sense-hat.ts` (e.g. 21.0°C, 1013.25 hPa, 45% humidity), returned unconditionally from every sensor call regardless of pixel state or call order, so two runs never disagree.
- **Labelling** (Req 17.5): every sensor value and the LED matrix element carry the text "emulated values" adjacent to them in the DOM, not only in a tooltip, so it survives a screen reader and a quick glance alike.
- **8x8 LED matrix** (Req 17.2): a `<div>` grid of 64 cells (not `<canvas>`, so each cell's current colour can be read back from the DOM for the matrix's own tests without a pixel-reading API) shown next to the output pane whenever a `sense_hat` lesson is running or has run; `set_pixel`/`set_pixels` write into an in-memory 8x8 array that drives the grid via `style.backgroundColor` text/property assignment, matching Req 17.9's "no `innerHTML`" rule and the project-wide Req 13.9 rule.
- **Unsupported calls** (Req 17.6, 17.7): any Sense HAT attribute access the shim does not implement raises Skulpt's own `AttributeError` rather than inventing a plausible-looking return value; `app/src/runner/sense-hat.ts` also exposes a pure `scanSenseHatCalls(code: string): string[]` used two ways — statically before a run (best-effort regex over `.` attribute access following a `sense_hat`/`SenseHat` name, mirroring the existing `scanImports` best-effort style in `fidelity.ts`) and again from the caught `AttributeError` during a run — so the per-lesson fidelity report can list both "found before running" and "hit while running" unsupported calls without pretending to catch every possible call statically.
- **No module available** (Req 17.8): this case is not new — it is one more input to the existing `classifyFidelity`/`SKULPT_MISSING_MODULES` machinery in `core/src/fidelity.ts`. Since the shim always ships with the Runner (it is app-side JS, not a Skulp engine file), "no engine provides `sense_hat`" cannot happen for `python`/`python3` lessons in this design; the existing Req 6.11 path (name it, state Trinket's own emulator is not available here) remains the fallback only if the shim is ever disabled or fails to register.

### Processing canvas (Req 18)

`COMPONENTS.md` names `trinketapp/processing.sk` as the component providing `processing` support on `/embed/python`, i.e. a Skulpt-level Python module (not a DOM graphics library) that itself expects a `<canvas>` element. The Runner therefore has two possible outcomes per lesson, decided once per run, not guessed from the module name alone:

1. **Supported path**: `runner.html`'s sandbox creates a dedicated `<canvas>` (the `Processing_Canvas`) before Skulpt starts, and — only if the Fork_Engine or an equivalent `.sk` Processing module is adopted per the Engine_Table — passes that canvas to the module exactly as the vendored `processing.sk` expects it to be supplied, so `size`, `frameRate`, `run`, `setup`, `draw` and the mouse handlers drive drawing on it. The Stop control reuses the existing iframe-reload mechanism (same 2-second bound as any other running program, Req 18.3), which also tears down any running Processing draw loop because the whole browsing context reloads.
2. **Unsupported path**: if the Processing_Canvas cannot be created in the sandbox, or no engine in the Engine_Choice provides the `processing` module (the outside check's own `Processing module: Canvas element not specified` failure on the Stock_Engine is exactly this case today, absent further vendoring), the Lesson is classified `can't run here` by the same `Fidelity_Classifier` rules used for any other unsupported construct (see "Classifier rules" below), naming `processing` and citing the Engine_Table's measured cause rather than inventing a new error message.

Both outcomes are recorded as one more Engine_Table row (Req 18.6) so the choice between them is traceable to measurement rather than to this design document's assumption.

### Archived image assets (Req 19)

**Extraction already named the gap; this closes it partway, on opt-in only.** `extractLesson` already returns asset names (Req 4.12) without ever fetching an asset. This design adds the asset `url` exactly as written in the capture to the same `assets` entries, still never fetched during extraction:

```ts
// core/src/types.ts — extends the existing Lesson shape
export interface AssetReference {
  name: string;
  url: string;   // Trinket's own (offline) asset URL, exactly as written in the capture
}

export interface Lesson {
  // ...existing fields unchanged...
  assetNames: string[];                 // kept, for back-compatible call sites
  assetReferences: AssetReference[];    // new: name + url pairs, same order as assetNames
}
```

`assetNames` stays because existing call sites and the existing round-trip property (Property 10) already depend on it; `assetReferences` is additive. The extraction round trip (Property 10) is extended, not replaced, to also generate and compare `assetReferences`.

**Availability text comes from the index, never a new request, unless opted in.** `core/src/fidelity.ts` gains a pure function:

```ts
export type AssetAvailability = "archived copy available" | "no archived copy found" | "availability unknown";

export function assetAvailability(assetUrl: string, index: IndexSource | null): AssetAvailability;
```

This only ever consults already-loaded Capture_Index data (never calls `fetch` itself — availability is a property of the *lesson's own* capture entry having been found via the existing `resolveReferences`, not of probing the asset's own Wayback status) so Req 19.3's "no request to determine availability" holds structurally: there is no network-capable code path in this function at all. When Archived_Image_Mode is off, the control simply is not wired to an asset-URL check; when it is on, the Runner's own image-loading (the `<img>` tag's own request, not a function call the design controls) is what hits `web.archive.org`, and that is exactly the one request Req 19.3 carves out as allowed under opt-in.

**Mapping names to archived copies.** `core/src/wayback-url.ts` gains a sibling to the existing capture-URL builder:

```ts
export function buildAssetImageUrl(timestamp: string, assetUrl: string): string;
// -> `https://web.archive.org/web/<14-digit-timestamp>im_/<assetUrl>`
```

This mirrors `build()`'s existing shape (`id_` → `im_`, same timestamp digit-count rule, same "use the URL exactly as stored" rule) rather than inventing a second URL-construction convention, and is the one new pure function the archived-image-mode property below exercises.

**Opt-in flag and the fragment payload.** `FragmentPayload` (defined under Fragment_Codec above) gains two optional fields so old fragments without them still decode:

```ts
export interface FragmentPayload {
  // ...existing fields unchanged...
  assetReferences?: AssetReference[];   // capped: at most 20, each field ≤ 100 code points (existing MAX_ASSET_* caps apply)
  archivedImageMode?: boolean;          // whether the teacher chose to load archived images; default false when absent
}
```

Decoding a fragment with neither field behaves exactly as before (`archivedImageMode` treated as `false`, `assetReferences` as `[]`), so this is backward compatible with fragments already created under the existing scheme version `'1'`; no new version byte is needed because the fields are additive and optional under the same JSON shape `JSON.parse`/`JSON.stringify` already tolerate.

**CSP for opt-in image loading.** `app/csp.ts`'s `buildCsp` already emits `img-src 'self' data:` unconditionally; this design adds exactly one more origin, `web.archive.org`, and only on `runner.html`'s own CSP (not the main app's), and only when Archived_Image_Mode is actually offered as a control (the directive is static per deployment, since CSP cannot be toggled per click — see the documented trade-off below):

```ts
// app/csp.ts — new, for runner.html specifically
export function buildRunnerCsp(dev = false): string {
  const directives = [
    "default-src 'none'",
    "script-src 'self'",
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    "img-src 'self' data: https://web.archive.org",
    "connect-src 'self'",
    "font-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  return directives.join('; ');
}
```

**Documented trade-off (Req 19.11).** Because a static `<meta http-equiv="Content-Security-Policy">` cannot be swapped at runtime when the visitor flips Archived_Image_Mode on, `runner.html`'s CSP allows `web.archive.org` in `img-src` at all times rather than only while the mode is on for that particular page load; the mode flag itself still gates whether the Runner code ever builds or assigns an `im_/` URL to an `<img>` element, so no image request happens unless the visitor opts in, even though the policy would technically permit one. `docs/runtime-fidelity.md` states this plainly: the CSP is scoped to `web.archive.org` and no other new host, but is not scoped to "only while the toggle is on," and the actual request gate is in application code, not in the CSP. This is also stated in the opt-in control's own description text (Req 19.11's second half).

**Fragment size.** Asset URLs add to `FRAGMENT_LENGTH_LIMIT` pressure on top of the existing provenance fields; the same length check (Req 7.8/7.9) already in `encodeFragment`'s call sites applies unchanged to the larger payload. When the limit is exceeded because of `assetReferences`/`archivedImageMode`, the App falls back to offering the Replacement_URL with those two fields omitted and the mode off (Req 19.13) — one more branch of the existing "report both numbers, don't offer a broken link" behavior, not a new mechanism.

### Classifier rules and the classifier-vs-browser agreement test (Req 17, 20)

`classifyFidelity` (existing, in `core/src/fidelity.ts`) is extended from a `TypeSegment`-only function to one that also looks at the Lesson body, becoming the `Fidelity_Classifier`:

```ts
export type FidelityClass = "runs" | "runs with notes" | "can't run here";

export function classifyLessonFidelity(
  lesson: Lesson,
  engineChoice: EngineChoice,
  engineTable: EngineTableFacts,  // which constructs/modules each engine is recorded as rejecting
): { class: FidelityClass; notes: string[] };
```

Rules (Req 17.2-17.6, 20.1-20.6 — the two requirements describe the same function, so one rule set satisfies both):
- No unsupported construct, no missing module, no assets, language is `python`: `runs`.
- Has assets, or imports an emulated module (`sense_hat`), or contains a construct the Engine_Table records as "runs with a difference" under the selected engine: `runs with notes`, one note per reason.
- Imports a module, or uses a construct, that no engine in the Engine_Choice runs (per `SKULPT_MISSING_MODULES` or the Engine_Table): `can't run here`, naming the module/construct.
- Contains a non-ASCII string literal and the selected engine's Engine_Table row records it as rejected: `can't run here`, naming the construct.
- Language is `python3`: capped at `runs with notes` regardless of the above, with the existing Req 6.3 "fidelity is unknown" note always included.

This is a strict superset of the existing `classifyFidelity`; `classifyFidelity` becomes a thin wrapper kept for callers that only have a type segment and no lesson body yet (e.g., before extraction).

**Agreement with the browser.** `tests/core/fidelity-agreement.test.ts` is not a property test: it iterates the fixed, finite Fidelity_Fixture list, looks up each fixture's Observed_Result from the Engine_Table data `docs/runtime-fidelity.md` records (loaded as a small typed JSON/TS table alongside the doc, not re-parsed from prose), computes `classifyLessonFidelity` on the fixture's own source, and asserts agreement under the rule Req 20.8 states (`runs`/`runs with notes` agrees only with "finished normally"; `can't run here` agrees only with "finished with a failure"). A fixture with no recorded Observed_Result fails the test rather than being skipped (Req 20.9). This is deliberately not PBT: the Observed_Result values are measured facts about specific fixtures in a real browser, not a space to generate over.

### `docs/runtime-fidelity.md`

Consolidates everything measured in this section so no claim floats free of its source: the Engine_Table (Req 16.3), the per-construct Engine_Choice and its citation (Req 16.4), the Sense_HAT_Emulator's exact supported-call list (Req 17.3), the CSP trade-off for Archived_Image_Mode (Req 19.11), and the outside check's seven-lesson counts stated as "one outside check on seven lessons," never as a rate (Req 16.10, echoing the product steering's fidelity rule).

### Testing strategy additions for this section

- **Property tests** (new, added to `tests/core/*.property.test.ts`): Properties 21-25 below.
- **Unit/example tests**: Sense HAT shim call coverage (supported calls return the fixed Emulated_Values; unsupported calls raise `AttributeError` and are named by `scanSenseHatCalls`); LED matrix cell rendering via DOM property assignment, not `innerHTML`; `buildRunnerCsp` output contains exactly one new origin; Processing canvas creation/Stop-timing against the `processing-sketch.py` fixture, parameterized by whichever engine(s) are shipped; the fixed-fixture classifier/Engine_Table agreement test described above; per-engine regression runs of the existing Requirement 5 example tests.
- **E2E (`tests/e2e/`, `npm run test:e2e`)**: the Verify_Script (`tests/e2e/verify-runtime-fidelity.ts`) runs every Fidelity_Fixture under every shipped engine in a real browser, writes the Engine_Table data consumed by the agreement test above, and exits non-zero if any fixture did not run (Req 21.5). Its own report-writing step reuses the same "counts sum to total" invariant as Property 23 below, by calling the same pure report-builder the property test exercises — so the e2e script and the property test share one implementation of "did the counts add up," rather than each re-deriving it.

## Revision: engine default, archived images, real index, live check, proxy (Requirements 22-27)

### Engine default per type (Req 22)

`chooseEngine(constructs, type)` in `core/src/fidelity.ts` takes the lesson type. `DEFAULT_ENGINE_BY_TYPE` is `python: fork`, `python3: stock`. Each `ENGINE_CHOICE` entry records what the rows show for one construct: `fork` (only the fork produced the expected result), `stock` (only stock did) or `either`. A lesson gets the other engine only when its scanned constructs require it and do not also require the type default's opposite; a lesson that needs both gets the type default. Constructs the line scan cannot see (integer or tuple colours through variables, `loadImage` of an asset) have entries marked unscanned: for `python` the fork default covers them.

Fixtures carry `expectedOutput`. `judgeOutput` turns a run that ended without an error but printed other text into `OutputMismatch`. This was added after an app check showed the fork printing `café` as `cafÃ©` in a literal that also had a backslash escape, which a "finished without error" measure had passed. That measurement produced the stock entries for non-ASCII literals and f-strings.

The Runner reads an optional `?engine=stock|fork` query parameter on `runner.html`, used only by the Verify_Script to force an engine for the comparison; it chooses between two static same-origin engines and loads nothing else. The comparison table in `docs/runtime-fidelity.md` has one row per fixture: forced stock, forced fork, old default, current rule.

### Archived images reach `loadImage` (Req 23)

Cause found: the Runner set `Sk.imageProxy` to return the asset only when it was a string, and archived images are held as `Image` objects, so every `loadImage` call got `data:,` and ended in `IOError: [Errno 2] No such file or directory`. The proxy function now returns the archived URL string for a loaded asset (the `src` of the preloaded image) and `data:,` otherwise. `RunnerEnv.errorNote(error)` lets the Runner append a note to a failed run's output. With the mode off and assets used, the note reads "This lesson needs N images that Trinket hosted..." and names the control. With the mode on and an image that failed, the note names it.

`core/src/fidelity.ts` gains `scanCircularImports(files)`: a file other than `main.py` that imports `main`, while `main.py` imports that file. The classifier adds a note and keeps `runs with notes`. The note says "when a name is used before it is defined" because CPython runs some circular shapes without error (checked on three shapes by hand). Nothing in the Runner changes for that lesson.

### Index format changes (Req 24)

Tuples become `[id, type, timestamp, originalUrl, status]`; the decoder accepts exactly five elements. Only 10 and 12 character IDs are written; 24-character IDs (6,021 distinct ones in the crawl) are skipped and counted, because the reference parser does not read them. The manifest gains `complete: boolean`, `missing: string[]` (entries like `python:page 3` or `glowscript`), `totalsByType`, and `captureCutoff`. A pure `core/src/index-build.ts` holds the row parsing and the best-capture choice (`chooseBest`): eligible rows are status 200, `text/html`, valid trinket embed URL, timestamp below `20260831000000`; the greatest timestamp wins, ties go to the smaller original URL text. `scripts/build-index.ts` does the I/O: sequential pages through `ia-client` with a disk cache, resumable, a total time budget, and a manifest written even when partial. Each row's type is read from its own address, not from the query that returned it (the `python` prefix also returned `python3` addresses). The query uses `sort=reverse` and `to=20260830235959` so that `collapse=urlkey` keeps the newest eligible capture per URL key; without them it keeps the oldest, and the newest may be the shutdown notice.

The sample index used by the fixture scenarios moves to `tests/fixtures/index/`. The e2e server serves it at `/index/` for fixture scenarios and serves `dist/index/` for the real-index scenario.

### Live check (Req 25)

`core/src/live-check.ts` (pure): `buildAvailabilityUrl(originalUrl)`, `parseAvailability(json, trinketId)` returning a `LiveCheckOutcome`, and `liveCheckTargets(reference)` (the original URLs to try: the one type, or `python` then `python3` for a bare ID). `app/src/adapters/live-check.ts` does the `fetch` with a 10 s abort, 4 in flight and a 100-reference cap. `applyLiveCheck(results, outcomes)` in core produces the final `LookupResult` with a `basis` field (`index`, `live check found`, `live check nothing`, `live check unavailable`) that the UI turns into text. The status set stays three values.

### Proxy (Req 27)

`proxy/src/handler.ts` is platform-free: it takes `(request, deps)` with injected `fetch`, `cache` (get/put), `now`, `contactUrl`, `limiter`. `proxy/src/worker.ts` binds it to Cloudflare Workers (`caches.default`, `CF-Connecting-IP`, a `CONTACT_URL` variable). `proxy/src/local.ts` runs it on `node:http` for local use. Size cap 2 MB checked on `Content-Length` and while reading. Rate limit: a fixed window per client key, 30 requests per minute, in memory per isolate (documented as best effort). `proxy/README.md` has the deployment steps.

## Revision: asset addresses, 24-character IDs, demonstration and identity (Requirements 28-31)

### Asset addresses in the fragment (Req 28)

`capReferences` no longer drops at 100 code points. Name limit stays 100; the address limit is `MAX_ASSET_REFERENCE_URL_LENGTH = 300`; `MAX_ASSET_REFERENCES = MAX_ASSET_NAMES = 40`. On the wire an address matching `^https://trinket.io/proxy/https://trinket-user-assets.trinket.io/([0-9a-f]{40}-[0-9a-f]{40})\.([a-z0-9]{1,5})$` is written as `{ "name": n, "k": "<hex>-<hex>", "e": "<ext>" }` and read back as the full address; any other address is written `{ "name": n, "url": u }`. The wire form is internal to `fragment.ts`; `FragmentPayload.assetReferences` stays `{name, url}[]`. The size budget was measured with 21 references of the known shape (see `docs/fragment-encoding.md`). Real hex does not compress below 4 bits per character, so the compact form saves the shared prefix only; the measured saving is reported, not assumed.

### 24-character IDs (Req 29)

One constant `TRINKET_ID_RE_SOURCE = "[0-9a-f]{10}(?:[0-9a-f]{2}|[0-9a-f]{14})?"` in `core/src/types.ts`-adjacent module `core/src/ids.ts` is used by the parser, shard decoder and row decision. A 24-character run is an ID; runs of other lengths stay non-IDs. Rebuild with `npm run build:index` after the cache is read; no request is sent because every URL is cached.

### Demonstration (Req 30)

The demo is a normal pass through the pipeline with three substitutions, all injected through existing interfaces: an `IndexSource` over `app/public/demo/index/` (one entry, ID `de0d000001`... see `app/src/demo/demo.ts`), a `CaptureAdapter` that reads `app/public/demo/capture.html` through same-origin `fetch`, and the normal `extractLesson`, runner host and replacement panel. `tests/fixtures/generate.ts` writes the demo capture and demo index to `tests/fixtures/demo/` and a copy to `app/public/demo/`; a test requires the copies to be identical and the capture to carry `__fixture: true`. The stage list (`app/src/ui/stages.ts`) is a pure state model (`waiting | working | done | failed`) rendered as an `<ol>`. The manual path for a real embed uses the same model with three steps.

### Identity (Req 30)

Typeface: a variable-weight display serif with a lit-from-below character for headings and a plain humanist sans for text and UI; both vendored as woff2 under `app/public/fonts/` with SIL OFL texts. The motif is the dead frame: the demonstration and every recovered lesson sit in a frame that is drawn first as a pale, cracked outline with the lesson area dim, then lit when the result arrives (a CSS transition on opacity and an outline, 700 ms, none under reduced motion). No pill badges, no single-accent-border boxes; statuses are plain words with a glyph and a ruled separator.

## Revision: archived image rule, runner page, exact states, identity, demonstration frame (Requirements 32-36)

### Archived image rule (Req 32)

`core/src/asset-images.ts` (pure): `imageAttempts(captureTimestamp, assetUrl)` returns up to three `{ kind: "latest" | "lesson" | "shutdown", label, url }`: `web/2im_/<url>`, `web/<lesson timestamp>im_/<url>`, `web/<CAPTURE_CUTOFF>im_/<url>`, with duplicates and non-14-digit timestamps removed. `core/src/wayback-url.ts` gains `buildLatestAssetImageUrl`.

`app/src/runner/archived-images.ts` replaces the sequential preload with `preloadArchivedImages(options)`: a pool of at most 6 workers over all assets of the lesson (`assetRefs`, not only the names found in the source), each asset trying its attempts in order with a timer per attempt and a budget per asset (8 s and 15 s in the first build; 30 s and 45 s after the measurement of Req 37). The image loader, the timer and an `AbortSignal` are injected, so unit tests use fake timers. The result holds, per asset, `{ name, outcome: "loaded" | "failed", attempt?: kind, url?, tried: n }`, and `onProgress({ loaded, failed, total })` fires after each asset settles. `createAssetLookup` answers by the exact name, then by the last path part. `assetsUsedBy` stays for the failure note and falls back to all assets when no name appears literally (names built at run time).

Runner: `run()` disables Run, shows "N of M images loaded" in `#run-state` and `#assets-progress`, and announces only the start and the end. Stop during loading aborts the signal, and `run()` returns without starting the program. After the preload the asset list shows `<name>: loaded (latest capture | capture from the lesson's date | capture nearest the shutdown)` or `not loaded (tried 3 captures)`, and one summary line (`summaryLine`) replaces the progress text in the images section. The output pane gets only a note per image that failed: the first build wrote the summary there and a fixture that compares the program's output failed on it.

### Archived image limits and the stall question (Req 37)

`tests/e2e/archive-timing.ts` is a project-made probe page driven by Playwright. It loads public, long-archived images (not lesson assets) through `web/2im_/<address>` at parallelism 1, 3 and 6 with no limit and prints the load times; with `--old-limit` it abandons each load at 8 s and prints what the browser reports; with `--platform` it prints what a cross-origin `Image` exposes (Resource Timing `responseStart` and `transferSize` are 0 and `fetch` with CORS is rejected, because the archive sends no CORS headers). So the page cannot see whether bytes are arriving, and an inactivity limit is not possible; the limits are fixed times taken from the measured maximum.

`preloadArchivedImages` gains `onStall(info)`: after 3 assets have settled as failed with zero loaded, workers stop taking new assets, `onStall({ settled: 3, remaining })` is called once, and its promise answers `true` (continue) or `false` (skip). On skip each remaining asset settles as `{ outcome: "failed", tried: 0, skipped: true }` and gets the blank image. The Runner shows the question in `#assets-stall` with two buttons; Stop aborts the signal, which resolves the question as skip.

### Runner page policy and editor (Req 33)

Processing.js 1.x (`processing.min.js`) appends one `<style>` whose text is fixed (an empty `@font-face` data URI named PjsEmptyFont). It violated `style-src 'self'` as `style-src-elem`. The Runner policy adds the element's `'sha256-...'` hash to `style-src` and nothing else. A test evaluates the string expression in the vendored file, hashes it and compares it with the policy. The data-URI font is not loaded unless text is drawn with it; if that raises a `font-src` violation the browser check will show it and `font-src` is left unchanged until it does.

Gutter: the gutter is a flex item of the same row as the scroller, so it grew to its own content height and never had anything to scroll. `contain: size` makes its height come from the row (the textarea's), and extra bottom padding equal to a scrollbar lets the last line number reach the same position as the last line.

### Exact states (Req 34)

`FidelityClass` becomes `"runs here" | "runs with notes" | "can't run here"`. `BatchRow` gains `fidelityClass?` and `identity?: "matched" | "unverified"`. `buildBatchReport` returns `readCount` (extracted rows), `classCounts`, `totalCount` and `summaryText` "R of T read from a capture (a runs here, b runs with notes, c can't run here)". The python3 type sentence is shown once: `typeTextFor(verdict, typeNote)` returns "" when the verdict's notes already contain it. The batch table sets `data-label` on each cell; below 40 rem the CSS shows rows as blocks.

### Identity (Req 35)

`core/src/identity.ts`: `checkIdentity(selectedId, { shortCode?, objectId? })` returns `{ kind: "match", by } | { kind: "mismatch", pageId, by } | { kind: "unmatched" }`; `pageOwnId` returns the ID to look up for an own entry (shortCode if it has an ID shape, else objectId if 24 hex). The Lesson type gains `shortCode?` and `objectId?`, read by the Extractor. `lesson.ts` calls the check before `showRecovered`: mismatch renders a notice with "Treat it as its own entry"; unmatched renders a notice with "Use it anyway, unverified" and then proceeds with `identity: "unverified"`. The workspace takes `lookUpId(id)` and `addEntry(result, text)` from `main.ts`, which looks the page's ID up (index, then live check), adds the result to the batch and the list, and opens a panel that starts with the page text.

### Demonstration frame (Req 36)

`#demo-frame` (class `tombstone frame`, `data-state="dead"`) in `index.html` holds `.tomb-dead` (the "No signal" text, absolutely positioned over the slot) and `#demo-slot`. `DemoHooks` gains `frame` and `slot`; `lesson.ts` mounts the Runner in the slot and sets `frame.dataset.state` to `lit` when the Runner has the lesson. `mountDemo.start()` sets it back to dead, sets `data-demo="on"` on the first screen (the dead-screen section takes the full width) and scrolls the frame into view. The transition is the existing 0.7 s opacity/outline one and is disabled under reduced motion.

## Revision: the outside check, hooks that see the shell, the manual step (Requirements 40-43)

### Documents (Req 40)
Only text changes, plus `tests/app/wording-rules.ts`: `stripExempt` stops dropping table rows and drops only code spans, fenced blocks, comments and the generated engine table (`docs/engine-table.json` is JSON, so it was never in the document list). A table row is checked as a line of text with `|` replaced by a full stop and a space, so one row can't hide four negatives.

### Hooks (Req 41)
`scripts/hooks/capture-rule.ts` holds the capture rule (moved out of `guard-capture.ts`, which keeps its stdin handling). `scripts/hooks/tree-watch.ts` holds the pure part of the shell hook: `signature(size, mtimeMs)` and `diffSnapshots(old, new)` return added, changed and removed paths, `testsFor(path)` maps `core/src/x.ts` to `tests/core/x.*.test.ts`, `app/src/ui/x.ts` to `tests/app/x.test.ts` when it exists, and `tests/**/*.test.ts` to itself. `after-shell.ts` is the `PostToolUse` command for `execute_bash`: it lists tracked and untracked files under the three roots (`git ls-files -co --exclude-standard`), takes a size-and-mtime signature of each, compares with `.kiro/hooks/.tree-state.json` (gitignored), stores the new state, runs the related tests (and the guard rule over changed files), and logs. `guard-staged.ts` runs the rule over `git diff --cached` and is installed as `.git/hooks/pre-commit` by `scripts/install-git-hook.ts` (`npm run prepare`), which refuses to overwrite an existing hook that it did not write.

### Manual input (Req 42)
`core/src/saved-page.ts` (pure): `decodeSavedPage(input: string | Uint8Array)` returns `{ text, container: "text" | "mhtml" | "webarchive" }`. MHTML: header block, boundary from `Content-Type`, parts split on `--boundary`, each part decoded by `Content-Transfer-Encoding` (quoted-printable, base64, else as is) and `charset`; the first part that holds `trinketObject` wins. Web archive: a binary plist (`bplist00`) is searched as bytes decoded leniently as UTF-8, because Safari stores the page bytes unchanged; an XML plist has its `<data>` values decoded from base64. `core/src/capture-input.ts` (pure): `diagnoseInput(text)` returns `empty | link | shutdown-notice | not-archived | toolbar | visible-text | page-without-lesson`, `hasToolbar(text)`, and `detectPlatform(ua, platform, touchPoints)` returns `{ os, browser, phone }` with `keysFor(platform)` giving the key names. `app/src/adapters/manual.ts`: `readDroppedFiles` reads bytes and calls `decodeSavedPage`; a drop with no file reads `text/uri-list` or `text/plain` instead; a file chooser input feeds the same function. `app/src/ui/lesson.ts` builds the steps from `keysFor`, and shows `describeDiagnosis` when extraction found no lesson.

### Bookmarklet (Req 43)
`core/src/handoff.ts`: `encodeHandoff(text)` is raw deflate (`fflate`) then base64url; `decodeHandoff(fragment)` returns text or a typed error, with a size limit. `buildBookmarklet(appUrl)` returns a `javascript:` URL that refetches `location.href` on the archive origin, checks for `trinketObject`, compresses with `CompressionStream("deflate-raw")`, base64url-encodes and calls `window.open(appUrl + "#capture=" + data)`. It alerts with a short sentence when the page holds no lesson or the browser lacks `CompressionStream`. `main.ts` reads `#capture=` at boot, replaces the URL with the bare address, decodes, extracts, and passes the page to `openOwnEntry(pageOwnId(...), lesson)`. The experiments and the reasons the other routes fail are written in `docs/adapter-contract.md`.

## Revision: language rules, long lessons, output floods, second measurement (Requirements 44-47, and 4.9 and 4.10)

### Code decoding (Requirement 4)
See "`code` variants" above: `unescapeHtmlEntities` once, then `parseFilesArray`, else one plain file. `wrapLessonInCapturePage` writes variant A entity-escaped (`plainEscaping` option: once, twice, none).

### Language rules (Requirement 44)
`core/src/language-rules.ts` (pure): `TRINKET_SETTINGS` (three objects copied from wrapper.js), `languageRulesFor(type, mainSource)` returning `{ name: "default" | "python2" | "python3", reason }`, `futureFor(presets, name, { needsPython3Switch })` and `rulesNote`. `runProgram(files, main, { rules, needsPython3Switch })` builds `__future__` with `futureFor` from the engine's own `Sk.python2` and `Sk.python3`. The Runner computes the rules from the main file as it is in the editor at Run, and writes the engine and rules sentences into the engine note. Measured in Node and in the harness before the code was written: the stock engine's `python3` key alone lets an f-string parse and removes `raw_input`, and Trinket's objects have no such key, so the key is on for the python3 rules and, under the default rules, only for a lesson that has an f-string (`scanConstructs` finds `fstring-literal`). Under the Python 2 rules the key stays off, so an f-string stops with the engine's own SyntaxError. The harness takes a `future` option and the table is measured with `rules: "by-type"`; `measureRulesComparison` runs every fixture twice (the engine's Python 3 flags, then the rules) and `docs/runtime-fidelity.md` holds both columns.

### Long lessons (Requirement 45)
`app/src/ui/long-lesson.ts`: `provenanceText(payload)` (the sentence and address the Runner shows, from `runner-model.ts`), `safeEntryNames(names)`, `buildLessonZip(payload)` (fflate `zipSync`, files plus `README.txt`) and `buildStandalonePage(payload, template)` (the template with the payload's fragment in `<script type="text/plain" id="afterclass-standalone-fragment">`). `scripts/build-standalone.ts` runs after `vite build`: it builds `runner-main.ts` as one IIFE with Vite, reads `dist/runner.html` and the vendored engines, and writes `dist/standalone/template.html`: the runner markup, the CSS in a `<style>`, the IIFE and the stock engine in inline scripts, the fork engine and Processing in `<script type="text/plain" data-src="...">` data blocks that `engine-loader.ts` runs by creating an inline script, and a CSP meta with one `sha256` per inline script and style, `connect-src 'none'` and the same `img-src` as the Runner. The script refuses to write the file when a vendored file holds `</script` or `<!--`. `runner-main.ts` reads the fragment block at start when it is not the placeholder. `replacement.ts` shows the reason and the two downloads in place of the link when the length is over the limit. `MAX_MESSAGE_FRAGMENT_LENGTH` becomes 1 MiB.

### Output cap (Requirement 46)
`core/src/output-cap.ts` (pure): `OutputTail` keeps the last OUTPUT_CAP_CHARS (100,000) characters and counts what it dropped (never starts on a lone low surrogate). `createTextOutput(el, { onCut })` appends to an `OutputTail` and redraws the pane at most once in 50 ms (first draw at once), with `flush()` at the end of a run. The note about dropped characters is an element beside the pane (`#output-cut`), announced once when the cap is first reached. The state text for a running program is "Running, press Stop to end". Processing and turtle canvases draw on their own; the check reads a non-blank canvas before one second.

### Figures and proxy (Requirement 47)
Documents only, and `proxy/src/handler.ts` decodes a gzip body (`Content-Encoding: gzip`, or the gzip magic bytes when the header was stripped) with `DecompressionStream` or `node:zlib`-free code (`fflate.gunzipSync`).

## Revision: measurement 3, HTML lessons, what each type does (Requirements 48-51)

### Measurement 3 and the record (Requirement 48)
Documents only. The block in `docs/runtime-fidelity.md` becomes one table with both builds side by side. `docs/kiro-usage.md` gets the correction of the Python 2 statement.

### Assembling an HTML lesson (Requirement 49)
`core/src/html-lesson.ts` is pure. It does not build a DOM. A small tokenizer walks the page text, which is the same way for scanning and for assembling, so the class the lesson panel shows and the page the frame shows cannot disagree. The tokenizer knows comments, a doctype, start tags with quoted attribute values (a `>` inside a quoted value does not end the tag), end tags and the raw-text elements `script`, `style`, `textarea` and `title` (their body ends at the matching end tag). Text outside tags is copied unchanged. A page that is not valid HTML still tokenizes: an unmatched `<` is text.

`assembleHtml(files, page, options)` returns `{ html, hosts, assetsUsed, missing, pages, linksOut, notes }`.

- Names: `normalizeRef(value, fromPage)` removes `?` and `#` parts, decodes percent escapes, removes `./` and a leading `/`, and resolves `../` against the page's directory. `findFile` tries the exact name, then the name ignoring case, then the last path part, then that ignoring case. `findAsset` does the same against the asset names and also matches an address equal to an asset's `url`.
- Elements: `link rel=stylesheet` becomes `<style>`; `script src` becomes an inline script (`</script` inside is written `<\/script`); a `defer` script is moved, in order, to the end of the body; `link` of other kinds is dropped when relative; `base` and `meta http-equiv=refresh` are dropped; `a href` to another `.html` file gets `href="#"` and `data-afterclass-page`; any other `a href` that is not `#...`, `mailto:`, `tel:` or `javascript:` gets `href="#"` and `data-afterclass-link` holding the address; every other attribute that names a resource and every `style` attribute and `<style>` body goes through `rewriteUrl`.
- `rewriteUrl(value, context)`: `data:`, `blob:`, `#...`, `about:` stay. A lesson file becomes a `data:` URI for text types (`svg`, `css`, `js`, `html`, `txt`, `json`) and otherwise an empty image. An asset becomes `options.assetUrls.get(name)` when the visitor allowed archived images and it loaded, otherwise the empty image (`BLANK_IMAGE`). An address with a host stays as written and is recorded in `hosts`. Anything else relative is recorded in `missing` and becomes the empty image or is dropped.
- CSS: `url(...)` and `@import` in style bodies and attributes use the same function. An `@import` of a lesson file is inlined, to a depth of 5.
- Scripts: `http(s)://host` found in script text and in `.js` files is recorded as a host with the kind "text in a script". It is only a mention: the page may not request it.
- A small bridge script is the first thing in the page. It sends `{ type: "page-link", name }` or `{ type: "link-out", url }` to the parent and does nothing else. It is inline, so the policy allows it.

### The frame and its policy (Requirement 49)
Three layers. `index.html` holds `html-runner.html` in a frame with `sandbox="allow-scripts"` (the same way as `runner.html`). `html-runner.html` has the editor and the controls, a strict policy of its own (`img-src` with `web.archive.org`, `frame-src 'self'`, `connect-src 'none'`), and holds `lesson-frame.html` in a frame with `sandbox="allow-scripts"`. `lesson-frame.html` is a real page so that it gets a policy of its own. Measured in Chromium 159.0.8154.6 (`docs/html-lessons.md`): a `srcdoc`, `data:` and `blob:` frame all inherit the policy of the page that holds them, so none of them can hold a lesson that is allowed more than that page.

`lesson-frame.html` carries a fixed policy that only sets the ceiling (it names no host and allows `https:` and `http:` sources, `'unsafe-inline'` and `'unsafe-eval'`). Its script waits for one message from its parent, then (1) adds `<meta http-equiv="Content-Security-Policy">` with the policy it was given, (2) makes a request to `https://csp-probe.invalid/` from an `Image` and waits for `securitypolicyviolation` (at most 1.5 s), (3) if no violation came, posts `{ type: "frame-status", state: "refused" }` and writes nothing, (4) otherwise `document.open()`, `document.write(html)`, `document.close()`, and posts `shown`. Measured: the meta policy added by script applies to the lesson written afterwards, and a lesson script that removes meta elements gets no more rights.

`htmlFramePolicy({ origins, archiveImages })` in core builds the policy text. The origins come from the visitor's checked hosts and are validated as `scheme://host[:port]` with `http` or `https`; anything else is dropped.

Navigation of the frame itself, measured in Chromium 159: a script that sets `location`, `location.replace`, clicks a link it made, or inserts `<meta http-equiv=refresh>` makes a frame request the address when the page that holds the frame has no `frame-src`. The lesson page's own policy has no directive for it (`navigate-to` is not implemented). The policy of the embedder does cover it: a frame's navigations are checked against the embedder's `frame-src`, and `html-runner.html` sets `frame-src 'self'`, so the request is not made (measured, with a control). A form submission is stopped by `form-action 'none'`; `window.open` is stopped by the sandbox. The Navigation API `navigate` event was tried inside the frame and did not stop it. A browser that checks differently is unmeasured.

Messages: `html-runner.html` sends `{ protocol: "afterclass-lesson-frame", version: 1, type: "show", csp, html }`; the frame answers with `frame-status` and the bridge's `page-link` and `link-out`. The parent accepts only messages whose `source` is the frame's window. `core/src/frame-messages.ts` holds the validators (pure).

### The HTML runner page (Requirement 49)
`app/html-runner.html` and `app/src/runner/html-runner-main.ts`. It speaks the host protocol of `messages.ts` (`ready`, `load`, `run` meaning Refresh, `stop` ignored) so `createRunnerHost` serves both pages (`runnerUrl`). States: `loaded` after the lesson is read and shown, `running` then `finished` for each show, `error` with the reason when the frame refused. It holds: the editor, Refresh, a page chooser (when there are several pages), the archived image section (reusing `archived-images.ts` and its texts), the list of hosts with one checkbox each, the frame, "What to expect" and the provenance. A show reads the editor files, runs `assembleHtml`, builds the policy from the checked origins, replaces the frame element and sends the page when the frame says `ready`.

### Fidelity of an HTML lesson (Requirement 49)
`classifyHtmlLesson(files, assetRefs)` in `core/src/fidelity.ts` runs `assembleHtml` and returns the same `LessonFidelity` shape with `runner: "html"`. `classifyLessonFidelity` calls it for type `html`. `runner` is `"python"` for the other types. `fidelityElements` prints "Runner: sandboxed web page" instead of the Python engine for `html`.

### Types (Requirement 50)
`core/src/type-support.ts`: `TYPE_SUPPORT: Record<TypeSegment, { runs: boolean; runner: "python" | "html" | null; label: string }>`, `typeCounts(totalsByType)` returning the two sums and the per-type rows, and `describeTypeSupport(type)`. The README table, `docs/index-build.md`, the first-screen text and the result rows take their words from it. For a type that is not run, `classifyLessonFidelity` names the type as the cause (existing behaviour) and the lesson panel adds a zip of the files. `extractLesson` names the single file of a `blocks` or `music` lesson `main.txt` (existing placeholder) and not `main.py`.

### Browser checks (Requirement 51)
`tests/e2e/verify-types.ts` (run by `npm run verify:types`) serves `dist/` and a second server on another port that records every request and answers with a one-pixel image, a style sheet, a script and an empty page. The fixtures' absolute addresses point at that second server and at hosts that the check routes to it. Every request of the page and its frames is logged by Playwright. The check asserts that the second server and the archive saw nothing with every opt-in off.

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

### Property 20: Plain-text code is entity-escaped in the capture and decoded exactly once

For any variant A source built from quotes, angle brackets, ampersands and entity-like pieces (`&lt;`, `&quot;`, `&#39;`, `&amp;`, `&amp;lt;`, `&#x41;`) that variant B does not claim: written entity-escaped once, the extracted file content equals the source; written escaped twice, it equals the source escaped once (one level decoded); written raw, only entity text in it is decoded.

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

For any batch of `LookupResult`s turned into `BatchRow`s, the counts of `recoverable`, `not captured` and `lookup unavailable` rows sum to the total row count Y, and the number of rows whose `extraction` is a successful `ExtractionResult` (R, used in the "R of T read from a capture" summary) is less than or equal to the number of `recoverable` rows.

**Validates: Requirements 9.2, 9.8, 9.9**

### Property 18: Batch report round trip

For any `BatchReport` value, `JSON.parse(JSON.stringify(report))` is deep-equal to `report`.

**Validates: Requirements 9.10**

### Property 19: One failing capture does not block the rest of a batch

For any batch of references where exactly one reference's supplied capture text causes `extractLesson` to return an error, every other reference in the batch still reaches its own correct extraction outcome (success or its own independent error), and the failing reference's error is reported without aborting batch processing.

**Validates: Requirements 9.6**

### Property 21: Archived image URL has the `im_` capture shape

For any syntactically valid 14-digit timestamp and any asset `url`, `buildAssetImageUrl(timestamp, url)` produces exactly `https://web.archive.org/web/<timestamp>im_/<url>`, with the same timestamp and url text that were passed in, unmodified.

**Validates: Requirements 19.1, 19.6**

### Property 22: Fragment round trip preserves asset references and the image-mode flag

For any `FragmentPayload` that includes `assetReferences` (zero or more name/url pairs, each within the existing length caps) and any boolean `archivedImageMode`, `decodeFragment(encodeFragment(payload))` returns `{ok: true, payload}` with `assetReferences` and `archivedImageMode` deep-equal to the originals, and for any payload that omits both fields, decoding returns `assetReferences: []` and `archivedImageMode: false`.

**Validates: Requirements 7.11, 19.15**

### Property 23: Fidelity classification rules hold for every lesson shape, and the classifier never throws or disagrees with itself

For any `Lesson` built from a generator that independently varies: presence of assets, presence of an emulated-module import (`sense_hat`), presence of a construct the Engine_Table records as "runs with a difference," presence of a module or construct no engine runs, a non-ASCII string literal paired with an engine recorded as rejecting it, and language (`python` vs `python3`), `classifyLessonFidelity` returns exactly one `FidelityClass` consistent with the rules stated in "Classifier rules" above (in particular: any `python3` lesson is never classified `runs`; any lesson with an unsupported module/construct is never classified `runs` or `runs with notes`); calling it twice on the same lesson, engine choice and Engine_Table facts returns the identical class and notes; and for any arbitrary string used as `Lesson` source, the function returns exactly one class without throwing.

**Validates: Requirements 17.1, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.10, 20.11**

### Property 24: Sense HAT pixel round trip

For any cell coordinate on the 8x8 grid and any colour triple of three integers from 0 to 255, calling `set_pixel` with that triple and then `get_pixel` for the same cell returns the same triple.

**Validates: Requirements 17.10**

### Property 25: Verification report counts always sum to the total

For any list of fixture-run outcomes, each independently `finished normally`, `finished with a failure` or `did not finish`, building the Verify_Script's report from that list yields counts for the three categories that sum to the length of the list.

**Validates: Requirements 21.3**

### Property 26: HTML assembly never throws, is stable, and leaves reference-free text unchanged
For any list of files and any page name, `assembleHtml` returns without throwing; running it again on its own `html` as the only file gives the same `html`; and for a page that contains no tag with a resource attribute, no `<style>`, no `<script>` and no `<a>` the output equals the input after the fixed head of the page.

**Validates: Requirements 49.3, 49.11**

### Property 27: No relative reference survives assembly
For any page built from a list of tags with relative `src`, `href`, `poster` and `url(...)` values (some resolvable, some not), the assembled page has no resource attribute whose value is a relative address, and every unresolvable one appears in `missing`.

**Validates: Requirements 49.2, 49.3**

### Property 28: The policy names exactly the allowed origins
For any list of strings, `htmlFramePolicy` names only those that are `http` or `https` origins, never `'unsafe-eval'` outside `script-src`, `web.archive.org` only when `archiveImages` is set, and the same policy for the same list in any order.

**Validates: Requirements 49.5, 49.11**

### Property 29: The classifier and the assembler agree
For any lesson of type `html`, the class is `can't run here` exactly when the lesson has no non-empty `.html` file, and `runs here` exactly when the assembly reports no assets, hosts, missing files or links out.

**Validates: Requirements 49.8**

### Reflection on property redundancy

Reviewed all properties above for redundancy before finalizing:
- Req 4.1, 4.2, 4.9, 4.10, 4.11, 4.12 and 4.14 were all individually "testable" in prework but are fully subsumed by the single round-trip Property 10 (if the round trip holds, fields are present, correctly typed, and escape sequences survive exactly) — kept as one property instead of four.
- Req 4.7 and 4.15 (truncation) were merged into one property (Property 11) since they describe the same behavior at "any cut point," not two separate behaviors.
- Req 2.1 and 2.12 both state the "exactly one status" invariant — merged into Property 6 rather than duplicated.
- Req 7.1, 7.2 (encode/build and decode/load) and 7.10, 7.11 were consolidated: the encode-then-decode round trip (Property 13) already implies that encoding succeeds and decoding recovers the payload; the "never throws" half was split out separately (Property 15) because it is a distinct universal claim (holds even for inputs that are *not* valid encoder output, which the round-trip property by construction never generates).
- Req 8.6 (provenance fields survive) was folded into Property 13 rather than given its own property, since provenance fields are ordinary fields of `FragmentPayload` and the round trip already covers them.
- Req 12.1, 12.2, 12.3, 12.4 (various specific rejection shapes) were combined into one property (Property 16) with multiple generator branches rather than four near-identical properties, per the "combine into one more comprehensive property" guidance.
- Requirements 17 and 20 describe the same `Fidelity_Classifier` function from two angles (17 frames it around Sense HAT/assets/emulated modules, 20 frames it around the browser-agreement check); their shared "exactly one class," "never throws" and "idempotent" criteria (17.1/20.1-20.6, 17.10/20.10, 17.11/20.11) were merged into one property (Property 23) with one generator branch per classification rule, rather than duplicated across two properties.
- Req 19.1 (asset url returned by the extractor) was not given a standalone property: it is an added field on the existing extraction round-trip generators (Property 10), the same way Req 4.12's asset *names* already are, since "the url round-trips through extraction" is exactly what that property already checks once the generator produces `assetReferences`.
- Req 7.11 and 19.15 (fragment round trip including the new optional fields) were written as one property (Property 22) that extends Property 13's existing scope rather than restating Property 13's Unicode generators; Property 22 only needs to vary `assetReferences`/`archivedImageMode`, since string-field Unicode coverage is already Property 13's job.
- Req 18.4 and 18.5 (classify `processing` as `can't run here` when the canvas or the module is unavailable) were not given a standalone property: they are one more generator branch of the classifier rules property (Property 23) — "a construct/module no engine runs" already covers `processing` without a separate statement.
- Requirement 20's criteria 7-9 (the fixed-fixture agreement test) were deliberately left out of the property list: they compare a pure function's output against externally measured, non-generated Observed_Result data for a small fixed fixture set, which is an agreement test over fixed data, not a property over generated input (see "Classifier rules and the classifier-vs-browser agreement test" above).

## Revision: the proxy as a build input, Sense HAT coverage, the board, a whole worksheet (Requirements 52-57)

### One fact about the proxy (Requirements 52, 53)
`core/src/proxy-config.ts` (pure) has `validateProxyUrl(raw, {strictHttps})`, `resolveProxyUrl(env)` (the build variable `VITE_PROXY_URL`, else the constant `PROXY_URL` of `core/src/product.ts`) and `proxyBlocks(proxyUrl)`, the text of each marked block. `vite.config.ts` calls `resolveProxyUrl` and throws on a bad value, so `npm run build` fails; the workflow runs `scripts/check-proxy-url.ts` first with `strictHttps` so that a local `http` address cannot reach Pages. `app/src/config.ts` exports the same value. `scripts/build-docs.ts` writes the marked blocks `<!-- proxy:NAME -->...<!-- /proxy:NAME -->` in `README.md`, `docs/submission.md`, `docs/kiro-usage.md`, `docs/adapter-contract.md` and `proxy/README.md`; `tests/app/proxy-docs.test.ts` compares each block with `proxyBlocks(resolveProxyUrl({}))` and scans the rest of those files for "not deployed" statements.

The proxy keeps one allow-list (`core/src/wayback-url.ts` `validate`). It accepts raw embed captures (`id_`) and nothing else; archived images are loaded by the Runner with `<img>` and never go through it. `ALLOW_ORIGIN` now also refuses a request whose `Origin` header differs (403, no upstream request); a request with no `Origin` passes. Rate behaviour toward the archive follows from the constants: 30 accepted requests per client per minute, 2 upstream requests in flight per instance, 3 attempts per accepted request at most, cache a day per data centre.

The lesson panel already falls back to the manual step when the proxy adapter fails (`startProxy` in `app/src/ui/lesson.ts`); the new test drives `createLessonWorkspace` with an adapter that fails in each of the three ways and checks the visible text.

### Sense HAT (Requirement 54)
The fork's `sense_hat` is a Python package (`hat.py`, `stick.py`) over a JavaScript module fed by the Trinket page (`Sk.sense_hat`); it is read from `skulpt-stdlib.js` in this repository (`tests/core/sense-hat-api.test.ts` extracts the public names of `class SenseHat`). The Runner keeps its own shim (the fork's package needs the page's `Sk.sense_hat` store and jQuery elements). The shim's Python grows to the fork's surface, and the host (`createSenseHatHost`) holds an `ImuState` (pitch, roll, yaw in degrees, default 0), derives accelerometer and compass raw values from it and keeps a joystick queue. LED rotation and flips work on the matrix with the fork's pixel maps. `SENSE_HAT_API` is the table of names with `supported`, which the test compares with the fork's names and `docs/runtime-fidelity.md` prints. Joystick callbacks are dispatched by `host.press(direction)` through `Sk.misceval.callsimAsync` (the fork's way); `wait_for_event` polls with `time.sleep`. `motion` has no class in the fork (`MotionSensor` is undefined there) and `load_image` needs files: both stay unsupported and end the run with an `AttributeError` that names the call.

### The board (Requirement 55)
In `runner.html` the Sense HAT section moves into `.drawing-col`, which is the right column at 44 rem and wider and sticks to the top of the viewport; below 44 rem the column order in the document is the reading order. `tests/e2e/verify-board.ts` (`npm run verify:board`) measures `getBoundingClientRect` of each board at 1280x800 and 390x844, uses the orientation fields and the joystick, and writes the screenshots. `tests/e2e/verify-worksheet.ts` (`npm run verify:worksheet`) builds once with and once without a proxy address and runs Recover all through `proxy/src/local.ts` with the fixture captures behind it.

### Whole worksheet (Requirement 56)
`core/src/rewrite.ts` finds ranges in the pasted text with `findEmbedRanges(text)` (an `<iframe>` element whose `src` holds an embed address, else the address itself with the characters `parseReferences` accepts) and `rewriteDocument(text, replacements)` replaces the ranges whose reference has a replacement. `core/src/worksheet.ts` holds the pure queue state (`createQueue`, one in flight, `next`, `cancel`, pause constant `WORKSHEET_PAUSE_MS = 2000`) and `buildWorksheetBlock`. `app/src/ui/worksheet.ts` draws the count, Recover all, Cancel, per-lesson state and the final block; it uses the same adapter and lesson reading as the panel (`lesson.ts` exports `recoverOne`), and exists only when `PROXY_URL` is set.

### Correctness properties added
### Property 30: A rewrite touches only the replaced ranges
For any text with embed ranges inserted at random places and any map, every byte outside the replaced ranges is unchanged and an empty map leaves the text equal.

**Validates: Requirements 56.3, 56.4**

### Property 31: A rewrite is idempotent
For any text and map, rewriting the output with the same map gives the output, and the output holds no mapped embed address.

**Validates: Requirements 56.3, 56.4**

### Property 32: Proxy address validation
For any string, `validateProxyUrl` accepts exactly the `https` URLs without credentials, query and fragment (and loopback `http` when not strict), and never throws; its error text never contains a password.

**Validates: Requirements 52.2**

## Revision: the deployed proxy (Requirement 58)

`PROXY_URL` in `core/src/product.ts` is the deployed Worker address. `resolveProxyUrl` already takes the build variable first and the constant second, so a build with the variable empty uses the constant; `scripts/check-proxy-url.ts` is changed to say so (`checkProxyUrl(raw, constant)` returns the line "VITE_PROXY_URL is empty: the build uses <origin> from core/src/product.ts" in that case, and still fails when a non-empty variable differs from a set constant). The workflow passes `vars.VITE_PROXY_URL` to both steps. `resolveProxyUrl` returns `undefined` for the build value `none` (a build with no proxy while the constant is set); `checkProxyUrl` refuses it. `proxyBlocks(url)` keeps its two states; the text of the set state says deployed, used by the published site, manual step as fallback. The statement of what the Worker does stays in `proxy/README.md` as prose; `tests/proxy/readme-numbers.test.ts` reads the numbers in it against `PROXY_RATE_LIMIT`, `PROXY_CACHE_SECONDS`, `PROXY_MAX_BODY_BYTES`, `PROXY_MAX_UPSTREAM_IN_FLIGHT` and `PROXY_MAX_REDIRECTS`.

What the code shows about visitors: `worker.ts` passes `CF-Connecting-IP` to the in-memory limiter as the bucket key; the limiter holds `{start, count}` per key in a `Map` and drops expired keys when the map passes 10,000 entries; nothing writes the key to storage and neither file logs. The cache key is the capture URL. The `User-Agent` sent to the archive names the project and `CONTACT_URL` and holds nothing of the caller. The code can't speak for Cloudflare's platform logs or analytics. The deployed Worker answers `Access-Control-Allow-Origin: *`, so `ALLOW_ORIGIN` isn't set on it (an observation of the response, 3 December 2026, not something the source shows).

`scripts/build-docs.ts` also writes `<!-- live-url -->` blocks in `docs/submission.md` (`liveUrlLine` already exists for the README). `tests/e2e/verify-deployed-proxy.ts` builds with the constant, serves `dist/` with the real index, draws 14 `python` entries from it with a seeded generator, pastes their original addresses, presses "Recover all" and records `page.on("request")` for every request outside the page's origin and its response status; then it sends two direct requests (an address outside the archive, an `im_` address). Output is counts and statuses.

## Revision: a first screen that performs a recovery (Requirements 26, 59, 60, 61)

**Where the generalization came from.** The first brief stated "most dead embeds cannot be recovered" from one sample of 60 IDs. The sentence went into `product.md`, then Requirement 26 and the Context, then the first screen, and `tests/app/readme.test.ts` and `verify-app.ts` required it. Requirement 26 now says the page reports each embed's own state and states no rate; the sample stays in the README's measured section as one observation with its scope.

**First run.** `app/src/ui/first-run.ts` mounts the primary action and the "Paste your own embeds" control into the first screen. The paste box and the type counts move into `#own-embeds` and "What this page can bring back", both closed until asked for. On press the module builds a Markdown document from `core/src/worksheet-sample.ts` (14 embed addresses; the attribution is shown next to it, not inside lesson text), runs the page's own lookup on it, and drives the existing Worksheet component (`mountWorksheet`) in a mode with no "Recover all" button: its queue (one request in flight, 2 s pause) fetches through the Proxy_Adapter. `recoverOne` also returns the lesson it read; the module gets it through the `onRead` option and opens the first one in the first-screen frame through the lesson workspace (`place` option: the frame and slot that the demonstration already uses, but with real provenance). Rows of the worksheet list become frames: dead, found (capture date), fetching, read (a button that opens it), failed with the reason. The output (block and rewritten document) is mounted by `outputMount` below the lesson.

**Fallback.** `recoverOne` for the first item returning `ok: false`, or a build with no proxy, aborts the queue, hides the frames, starts the bundled demonstration (`mountDemo`'s `start`) and writes one sentence naming which one is showing and why. "Try the real worksheet again" restarts. A later failure only marks its own frame.

**How it came back.** `core/src/recovery-facts.ts` returns `{capture: Row[], rerun: Row[]}` from the entry, the lesson, `classifyLessonFidelity`, `chooseEngine`, `languageRulesFor` and the fragment length. The engine reason is the first sentence of the deciding `ENGINE_CHOICE` entry, or for a type default the type's measured reason. `lesson.ts` renders it as a two-group `<dl>` before the provenance block. No new data: every row is read from a module that already decides it.

**Two engines.** `app/src/ui/engine-compare.ts` loads one lesson's fragment into two runner frames, `runner.html?engine=stock` and `runner.html?engine=fork` (the runner's existing switch), starts both and writes each frame's reported state; the check reads each frame's output pane. It is offered for lesson `89715091e4` only, which the audit of the 14 lessons showed to end differently on the two engines (Requirement 60.5). The orientation lesson stays the demonstration of work done after the find.

**Measurement.** `tests/e2e/verify-first-run.ts` counts visible words in the viewport (text nodes whose box intersects it, excluding hidden elements), counts actions, and times load to a running recovered lesson (the lesson frame reports `running`). `tests/app/wording.test.ts` reads `dist/index.html` besides the source page, and the check applies `checkWording` to the visible text it read.

**Wording.** `checkWording` takes `{ strict: true }`: zero of the extended list of uncontracted negatives. The test uses it for the page, README, submission, usage write-up and UI strings, and the old allowance of 2 for the other documents.

### Property 33: The recovery card is built for any lesson shape

For any type string, any list of files and any fragment length, `describeRecovery` never throws, returns at least the capture date and the files read for stage one and at least one row for stage two, and every row has a label and a text.

**Validates: Requirements 60.1, 60.2**

## Revision: the result and its stages in view (Requirement 62)

**Order.** `#first-run-status` is followed, in the page, by the progress (`#first-run-worksheet`: a `progress` bar, the count and Cancel), the strip (`#first-run-strip`), the two actions (`#first-run-tools`), the frame (`#demo-frame`), and last the 14 frames (`#first-run-frames`, passed to `mountWorksheet` as `listMount`). The old narrow-screen reordering by CSS `order` is gone. When the first lesson opens, the page scrolls the top of this column into view again, because the first scroll (at the press) runs before the page has its height.

**Narrow runner.** `runner-main.ts` sets `#lesson[data-result]` to `drawing` (Sense HAT, Processing, turtle imports on a lesson that runs) or `text`. Below 44 rem `runner.css` puts the drawing column first for `drawing` and the output row first for `text`.

**Strip.** `describeStrip(input)` in `recovery-facts.ts` (pure): Found from the 14-digit timestamp (`longCaptureDate`, UTC), Read from the file count, Running from the engine the classifier picked plus the emulator or canvas of the imports, Replacement from the fragment length. `lesson.ts` renders it through `place.strip` with `renderStrip` (a list, arrows drawn by CSS, a "Full card" button that scrolls to and focuses the card's heading). `place.onHost` gives the first-run module the runner host of the lesson shown.

**Tilt.** A fourth host command `tilt` (`yaw`, integer 0 to 359; `parseHostCommand` rejects anything else) is posted by `RunnerHost.tilt`, only once the frame is ready. The runner sets `#imu-yaw` and dispatches `input`, the path of a typed value. "Tilt the board" opens the orientation lesson through the workspace, waits for the host to report running, then waits 3 s, sets 90, waits 3 s, sets 200, and writes "Yaw set to N degrees (emulated value)." A new press or a new run cancels the steps.

**Both engines.** The existing `mountEngineCompare` is started by "Run on both engines" and scrolled into view; its two columns stay side by side from 56 rem.

**Heading.** `lessonHeading(name, originalUrl)` in `core/src/lesson-title.ts` is used by both runner pages for the `h1` and the document title.

**Progress.** In frames mode `mountWorksheet` hides the count line and shows a `progress` plus "n of 14 back." The status sentences of the first-run module are one short sentence each.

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
- Sense HAT shim call coverage, LED matrix rendering, `buildRunnerCsp` output, Processing canvas/Stop-timing and the fixed-fixture classifier/Engine_Table agreement test (Req 17, 18, 19.10, 20.7-20.9), as detailed under "Testing strategy additions for this section" above.

**Fixtures** (`tests/fixtures/`, including `tests/fixtures/runtime/` for the Fidelity_Fixtures listed under "Engine selection" above): lessons written specifically for this project (never real Trinket content), each wrapped in the `trinketObject` page shape via `wrapLessonInCapturePage` and marked `"__fixture": true` as required by the marker convention above. These back both the example tests and the round-trip property tests' example-based regression cases (minimal counterexamples fast-check finds are added here too).

**End-to-end check** (`tests/e2e/`, run via `npm run test:e2e`, kept separate from `npm test` per the tech steering): one browser test that pastes a known fixture embed reference into the app, supplies the matching fixture capture text through the Manual adapter, confirms the lesson extracts and the Run control executes it in the Runner producing expected output, and confirms a Replacement_URL is produced and that opening it in a fresh page load (simulating the teacher's pasted replacement) reproduces the same lesson without any network request for lesson data (Req 15.4, 7.2). `tests/e2e/verify-runtime-fidelity.ts` (Req 21) is a second, separate e2e script: it runs every Fidelity_Fixture under every shipped engine, writes the Engine_Table data and the pass/fail/not-run report described under "Runtime fidelity" above, exits non-zero if any fixture did not run, and never includes real Trinket lesson text in its report (Req 21.8, same marker-scan pattern as Req 14.5).
