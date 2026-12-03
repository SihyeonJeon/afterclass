/**
 * Lesson extraction from Wayback capture text.
 *
 * Observed capture layout (checked against real captures, 2017-2025): a plain
 * `<script>` block holds `trinketObject = { ...JSON... };` followed by other
 * assignments such as `draftObject   = undefined;`. The object is plain JSON
 * written directly into the script. It is NOT HTML-entity-escaped as a whole.
 * The one string the format entity-escapes is `code`, in both of its variants
 * (an escaped JSON array of files, or an escaped single source file; 62 real
 * captures: 58 arrays, 4 single files, two of them with `&#39;` where Python
 * needs quotes and none with a raw quote or angle bracket). `code` is therefore
 * decoded first, one level, and only then read as an array or as plain text.
 * Every other string value (name, file names, asset names) is kept as written.
 *
 * Decoder behaviour for odd input (decideCode below, tested in extract.regression):
 *  - Exactly one level is decoded. A source escaped twice (`&amp;quot;`) comes out
 *    with visible `&quot;`; that text is also what a lesson that really contains
 *    `&quot;` looks like once, so no second pass is made.
 *  - A partly escaped source (some quotes raw, some `&quot;`) decodes to the quotes
 *    it was meant to have: raw characters pass through, entities are decoded.
 *  - An `&` that does not start a known entity (`a & b`, `&&`, `&nbsp;`, `&amp`
 *    with no semicolon) is kept as it is.
 *
 * The capture is treated as text only. Nothing here evaluates, renders or
 * injects archived content. We locate the object by a string- and escape-aware
 * brace scan (never a regex to the next `;` or `</script>`) and `JSON.parse` it.
 * No DOM, no network, no Node-only APIs.
 */

import type {
  ExtractionError,
  ExtractionErrorKind,
  ExtractionResult,
  Lesson,
  LessonFile,
} from "./types";

const MARKER = "trinketObject";

/** Name given to the single file of a plain-text (variant A) lesson. */
const PLAIN_FILE_NAMES: Readonly<Record<string, string>> = {
  python: "main.py",
  python3: "main.py",
};
/** Observed only for python; other languages are unverified, so the name is a placeholder. */
const FALLBACK_PLAIN_FILE_NAME = "main.txt";

export const NO_LESSON_OBJECT_MESSAGE =
  "No trinketObject found in the capture. If this came from Wayback's own \"page not available\" page, " +
  "the capture URL was probably missing the exact original URL including its query string " +
  "(for example ?toggleCode=true). Use the original URL stored in the index, unchanged.";

/** Fixed, small entity table. Anything else is left as written. */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  quot: '"',
  apos: "'",
  amp: "&",
  lt: "<",
  gt: ">",
};

/** Single-pass HTML entity decode (named subset and numeric). One level only. */
export function unescapeHtmlEntities(text: string): string {
  return text.replace(
    /&(?:#[xX]([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z]+));/g,
    (whole, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
      if (name !== undefined) {
        return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name)
          ? NAMED_ENTITIES[name]!
          : whole;
      }
      const code = hex !== undefined ? parseInt(hex, 16) : parseInt(dec as string, 10);
      // Reject out-of-range code points and lone surrogates; keep text as written.
      if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
      return String.fromCodePoint(code);
    },
  );
}

function fail(kind: ExtractionErrorKind, message: string, field?: string): ExtractionResult {
  const error: ExtractionError = field === undefined ? { kind, message } : { kind, field, message };
  return { ok: false, error };
}

type Scan =
  | { kind: "object"; json: string }
  | { kind: "truncated" }
  | { kind: "no-object" };

/**
 * Find the balanced `{...}` that starts at `text[start]`. String- and escape-aware,
 * so `;`, `}` and `</script>` inside string values do not end the object.
 */
function scanObject(text: string, start: number): Scan {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return { kind: "object", json: text.slice(start, i + 1) };
    }
  }
  return { kind: "truncated" };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Variant B of `code`, on text that is already entity-decoded: a JSON array of
 * `{ name: string, content: string }` objects. Strict: anything else returns
 * `undefined` and the caller reads the text as one plain source file.
 */
export function parseFilesArray(decoded: string): LessonFile[] | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return undefined;
  const files: LessonFile[] = [];
  for (const f of parsed as unknown[]) {
    if (!isRecord(f) || typeof f["name"] !== "string" || typeof f["content"] !== "string") {
      return undefined;
    }
    files.push({ name: f["name"], content: f["content"] });
  }
  return files;
}

/**
 * Entity-decode `code` once, then decide: a strict array of files, or one plain source file
 * holding the decoded text. Exported so tests can tell which strings would be read as an array.
 */
export function decodeFilesVariant(code: string): LessonFile[] | undefined {
  return parseFilesArray(unescapeHtmlEntities(code));
}

function validate(value: unknown): { ok: true; lesson: Lesson } | { ok: false; field: string } {
  if (!isRecord(value)) return { ok: false, field: "trinketObject" };

  if (typeof value["code"] !== "string") return { ok: false, field: "code" };
  if (typeof value["lang"] !== "string") return { ok: false, field: "lang" };
  const language = value["lang"];

  // A missing or null title is tolerated (shown as empty); any other type is not.
  const rawName = value["name"];
  if (rawName !== undefined && rawName !== null && typeof rawName !== "string") {
    return { ok: false, field: "name" };
  }

  const rawAssets = value["assets"];
  if (rawAssets !== undefined && rawAssets !== null && !Array.isArray(rawAssets)) {
    return { ok: false, field: "assets" };
  }
  const assetNames: string[] = [];
  const assetReferences: { name: string; url: string }[] = [];
  for (let i = 0; i < ((rawAssets as unknown[] | undefined | null)?.length ?? 0); i++) {
    const a = (rawAssets as unknown[])[i];
    if (!isRecord(a)) return { ok: false, field: `assets[${i}]` };
    // Count every entry even if its name is unusable, so the number stays honest.
    const assetName = typeof a["name"] === "string" ? a["name"] : "";
    assetNames.push(assetName);
    // The url is kept exactly as written and is never requested here.
    assetReferences.push({ name: assetName, url: typeof a["url"] === "string" ? a["url"] : "" });
  }

  const decoded = unescapeHtmlEntities(value["code"]);
  const files = parseFilesArray(decoded) ?? [
    { name: PLAIN_FILE_NAMES[language] ?? FALLBACK_PLAIN_FILE_NAME, content: decoded },
  ];

  const lesson: Lesson = {
    files,
    name: typeof rawName === "string" ? rawName : "",
    language,
    assetNames,
    assetReferences,
  };

  // Identity keys, kept only when they are strings (real captures: shortCode and a 24-character id).
  if (typeof value["shortCode"] === "string" && value["shortCode"] !== "") lesson.shortCode = value["shortCode"];
  if (typeof value["id"] === "string" && value["id"] !== "") lesson.objectId = value["id"];

  const updated = value["lastUpdated"];
  if (updated !== undefined && updated !== null) {
    if (typeof updated !== "string") return { ok: false, field: "lastUpdated" };
    lesson.lastUpdated = updated;
  }
  return { ok: true, lesson };
}

/** Matches the text between the marker and the value: optional space, `=`, optional space. */
const ASSIGN_RE = /^\s*=\s*/;

/** Returns undefined when this marker occurrence is not followed by an assignment. */
function extractAt(captureText: string, markerIndex: number): ExtractionResult | undefined {
  const after = captureText.slice(markerIndex + MARKER.length);
  const assign = ASSIGN_RE.exec(after);
  if (!assign) return undefined;
  const start = assign[0].length;
  if (start >= after.length) {
    return fail("truncated-input", "The capture ends before the lesson object starts.");
  }
  if (after[start] !== "{") return fail("malformed-json", "No JSON object follows trinketObject =.");
  const scan = scanObject(after, start);
  if (scan.kind !== "object") {
    return fail("truncated-input", "The capture ends before the end of the lesson object.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(scan.json);
  } catch {
    return fail("malformed-json", "The lesson object is not valid JSON.");
  }
  const checked = validate(parsed);
  if (!checked.ok) {
    return fail("invalid-shape", `Missing or wrongly typed field: ${checked.field}.`, checked.field);
  }
  return { ok: true, lesson: checked.lesson };
}

/**
 * Extract a Lesson from capture text. Never throws; returns a typed error instead.
 * Only occurrences of `trinketObject` followed by `=` count. If there are several,
 * the first that yields a lesson wins; otherwise the error for the first one is returned.
 */
export function extractLesson(captureText: string): ExtractionResult {
  try {
    if (typeof captureText !== "string") return fail("no-lesson-object", NO_LESSON_OBJECT_MESSAGE);
    let firstError: ExtractionResult | undefined;
    let from = captureText.indexOf(MARKER);
    while (from !== -1) {
      const result = extractAt(captureText, from);
      if (result?.ok) return result;
      if (result) firstError ??= result;
      from = captureText.indexOf(MARKER, from + MARKER.length);
    }
    return firstError ?? fail("no-lesson-object", NO_LESSON_OBJECT_MESSAGE);
  } catch {
    // Defensive: the contract is "never throw".
    return fail("malformed-json", "The capture could not be read.");
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface WrapOptions {
  /**
   * The identity keys written into the object. Default: derived from the embed ID in
   * `provenance.originalUrl` (a 10 or 12 character ID becomes `shortCode` and a made-up 24
   * character `id`; a 24 character ID becomes `id` and a made-up `shortCode`). `null` leaves
   * the key out.
   */
  identity?: { shortCode?: string | null; id?: string | null };
  /**
   * `plain`: `code` is the single source file, entity-escaped (variant A). The lesson must have
   * exactly one file. `files`: `code` is the entity-escaped JSON array of files (variant B).
   * Default: `plain` for a single-file lesson, otherwise `files`.
   */
  variant?: "plain" | "files";
  /**
   * How a `plain` source is written. `once` (default): quotes, `<`, `>` and `&` as entities,
   * like the real captures. `twice`: escaped two times. `none`: written raw (what the earlier
   * brief assumed; no real capture looks like this).
   */
  plainEscaping?: "once" | "twice" | "none";
  /** Text between the marker and the object. Must match `\s*=\s*`. Default ` = `. */
  assign?: string;
  /**
   * How the object's JSON is written. `none`: as JSON.stringify does. `slash`: `</` written
   * as `<\/`. `u003c`: every `<` written as `\u003c`. All three are valid JSON.
   */
  jsonEscapes?: "none" | "slash" | "u003c";
}

/** Text that follows the object in the generated page. The object ends right before `;` + this. */
export const FIXTURE_PAGE_TRAILER = "\ndraftObject   = undefined;\nsomethingElse = null;\n</script>\n";

function fixtureIdentity(
  originalUrl: string,
  given: { shortCode?: string | null; id?: string | null } | undefined,
): { shortCode: string | null; id: string | null } {
  const m = /\/embed\/[A-Za-z0-9]+\/([0-9a-f]{10}(?:[0-9a-f]{2}|[0-9a-f]{14})?)(?![0-9a-f])/.exec(originalUrl);
  const embedId = m?.[1];
  let shortCode = "0123456789";
  let id = "0123456789abcdef01234567";
  if (embedId !== undefined) {
    if (embedId.length === 24) {
      id = embedId;
      shortCode = embedId.slice(0, 10);
    } else {
      shortCode = embedId;
      id = (embedId.repeat(3) + "000000").slice(0, 24);
    }
  }
  return {
    shortCode: given?.shortCode === undefined ? shortCode : given.shortCode,
    id: given?.id === undefined ? id : given.id,
  };
}

/**
 * Test helper: write a capture page in the observed layout. The object is plain JSON
 * inside a `<script>` block, followed by other assignments. It carries the keys seen in real
 * captures with invented values, plus `"__fixture": true` (an ignored extra key). Provenance
 * goes in an HTML comment outside the object.
 */
export function wrapLessonInCapturePage(
  lesson: Lesson,
  provenance: { timestamp: string; originalUrl: string },
  options: WrapOptions = {},
): string {
  const variant = options.variant ?? (lesson.files.length === 1 ? "plain" : "files");
  const assign = options.assign ?? " = ";
  if (!/^\s*=\s*$/.test(assign)) throw new RangeError("assign must be whitespace, =, whitespace");
  let code: string;
  if (variant === "plain") {
    if (lesson.files.length !== 1) throw new RangeError("plain variant needs exactly one file");
    const raw = lesson.files[0]!.content;
    const how = options.plainEscaping ?? "once";
    code = how === "none" ? raw : how === "twice" ? escapeHtml(escapeHtml(raw)) : escapeHtml(raw);
  } else {
    code = escapeHtml(JSON.stringify(lesson.files.map((f) => ({ name: f.name, content: f.content }))));
  }
  const identity = fixtureIdentity(provenance.originalUrl, options.identity);
  const object: Record<string, unknown> = {
    __fixture: true,
    ...(identity.id !== null ? { id: identity.id } : {}),
    code,
    lang: lesson.language,
    name: lesson.name,
    description: null,
    ...(identity.shortCode !== null ? { shortCode: identity.shortCode } : {}),
    lastUpdated: lesson.lastUpdated ?? null,
    assets: lesson.assetNames.map((name, i) => ({
      id: i,
      name,
      url: lesson.assetReferences[i]?.url ?? "https://assets.invalid/fixture/" + i,
      thumbnail: null,
    })),
    settings: { testsEnabled: false, nested: { brace: "}", semi: ";" } },
    _owner: { id: 2, name: "fixture author" },
    hash: "fixture",
    snapshot: null,
    metrics: { runs: 0 },
  };
  let json = JSON.stringify(object);
  if (options.jsonEscapes === "slash") json = json.replace(/<\//g, "<\\/");
  else if (options.jsonEscapes === "u003c") json = json.replace(/</g, "\\u003c");
  const note = escapeHtml(`${provenance.timestamp} ${provenance.originalUrl}`);
  return (
    "<!DOCTYPE html>\n<html><head><meta charset=\"utf-8\"></head><body>\n" +
    `<!-- capture ${note} -->\n` +
    `<script>\nvar before = 1;\ntrinketObject${assign}${json};${FIXTURE_PAGE_TRAILER}` +
    "</body></html>\n"
  );
}
