/**
 * Lesson extraction from Wayback capture text.
 *
 * The capture is treated as text only. Nothing here evaluates, renders or
 * injects archived content: we locate the `trinketObject` value with a
 * string-aware brace scan, un-escape HTML entities, and `JSON.parse` it.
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

/** Fixed, small entity table. Anything else is left as written. */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  quot: '"',
  apos: "'",
  amp: "&",
  lt: "<",
  gt: ">",
};

/** Single-pass HTML entity decode (named subset and numeric). */
function unescapeHtmlEntities(text: string): string {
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

/** Find the balanced `{...}` starting at the first `{` in `text`. String- and escape-aware. */
function scanObject(text: string): Scan {
  const start = text.indexOf("{");
  if (start === -1) {
    // Nothing but the assignment punctuation after the marker means the value was cut off.
    return /^[\s=:"'(]*$/.test(text) ? { kind: "truncated" } : { kind: "no-object" };
  }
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

function pick(obj: Record<string, unknown>, keys: readonly string[]): { key: string; value: unknown } | undefined {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
      return { key, value: obj[key] };
    }
  }
  return undefined;
}

// Canonical key first; the rest are tolerated aliases.
const NAME_KEYS = ["name", "title"] as const;
const LANGUAGE_KEYS = ["language", "lang", "type"] as const;
const UPDATED_KEYS = ["lastUpdated", "updated", "updated_at", "modified"] as const;

function validate(value: unknown): { ok: true; lesson: Lesson } | { ok: false; field: string } {
  if (!isRecord(value)) return { ok: false, field: "trinketObject" };

  if (!Array.isArray(value["files"])) return { ok: false, field: "files" };
  const files: LessonFile[] = [];
  const rawFiles = value["files"] as unknown[];
  for (let i = 0; i < rawFiles.length; i++) {
    const f = rawFiles[i];
    if (!isRecord(f)) return { ok: false, field: `files[${i}]` };
    if (typeof f["name"] !== "string") return { ok: false, field: `files[${i}].name` };
    if (typeof f["content"] !== "string") return { ok: false, field: `files[${i}].content` };
    files.push({ name: f["name"], content: f["content"] });
  }

  const name = pick(value, NAME_KEYS);
  if (!name || typeof name.value !== "string") return { ok: false, field: name?.key ?? "name" };

  const language = pick(value, LANGUAGE_KEYS);
  if (!language || typeof language.value !== "string") {
    return { ok: false, field: language?.key ?? "language" };
  }

  const lesson: Lesson = { files, name: name.value, language: language.value };

  const updated = pick(value, UPDATED_KEYS);
  if (updated && updated.value !== null) {
    if (typeof updated.value !== "string") return { ok: false, field: updated.key };
    lesson.lastUpdated = updated.value;
  }
  return { ok: true, lesson };
}

function extractAt(captureText: string, markerIndex: number): ExtractionResult {
  const rest = unescapeHtmlEntities(captureText.slice(markerIndex + MARKER.length));
  const scan = scanObject(rest);
  if (scan.kind === "truncated") {
    return fail("truncated-input", "The capture ends before the end of the lesson object.");
  }
  if (scan.kind === "no-object") {
    return fail("malformed-json", "No JSON object follows trinketObject.");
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
 * If the marker occurs several times, the first occurrence that yields a lesson wins;
 * otherwise the error for the first occurrence is returned.
 */
export function extractLesson(captureText: string): ExtractionResult {
  try {
    if (typeof captureText !== "string") {
      return fail("no-lesson-object", "No trinketObject found in the capture.");
    }
    let from = captureText.indexOf(MARKER);
    if (from === -1) return fail("no-lesson-object", "No trinketObject found in the capture.");
    let firstError: ExtractionResult | undefined;
    while (from !== -1) {
      const result = extractAt(captureText, from);
      if (result.ok) return result;
      firstError ??= result;
      from = captureText.indexOf(MARKER, from + MARKER.length);
    }
    return firstError as ExtractionResult;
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

/**
 * Test helper: write a capture page in the `trinketObject` shape, with the JSON
 * HTML-escaped and a `"__fixture": true` marker inside the object.
 * Provenance goes in an HTML comment outside the object.
 */
export function wrapLessonInCapturePage(
  lesson: Lesson,
  provenance: { timestamp: string; originalUrl: string },
): string {
  const object: Record<string, unknown> = {
    __fixture: true,
    files: lesson.files.map((f) => ({ name: f.name, content: f.content })),
    name: lesson.name,
    language: lesson.language,
  };
  if (lesson.lastUpdated !== undefined) object["lastUpdated"] = lesson.lastUpdated;
  const escaped = escapeHtml(JSON.stringify(object));
  const note = escapeHtml(`${provenance.timestamp} ${provenance.originalUrl}`);
  return (
    "<!DOCTYPE html>\n<html><head><meta charset=\"utf-8\"></head><body>\n" +
    `<!-- capture ${note} -->\n` +
    `<script>var trinketObject = ${escaped};</script>\n` +
    "</body></html>\n"
  );
}
