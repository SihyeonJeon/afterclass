/**
 * The capture rule, shared by the write guard (PreToolUse), the shell hook (PostToolUse), and the
 * git pre-commit check: text that holds a `trinketObject` assignment to a lesson-shaped object and
 * has no `"__fixture": true` marker looks like a real Trinket lesson. Pure; no I/O.
 *
 * Steering rule enforced: "No real Trinket lessons anywhere in the repo."
 */

/** `trinketObject = {` with any whitespace; `==` / `===` comparisons do not count. */
const ASSIGNS_OBJECT = /trinketObject\s*=(?!=)\s*\{/;

/** Keys seen in real capture objects (see docs/pbt-findings.md). */
const LESSON_KEYS = [
  "id", "code", "lang", "name", "description", "shortCode", "lastUpdated",
  "assets", "settings", "_owner", "hash", "snapshot", "metrics",
];

const QUOTE = String.raw`(?:"|&quot;|&#34;|\\")`;
const FIXTURE_MARKER = new RegExp(`${QUOTE}__fixture${QUOTE}\\s*:\\s*true\\b`);

function lessonKeyCount(text: string): number {
  let n = 0;
  for (const key of LESSON_KEYS) {
    if (new RegExp(`${QUOTE}${key}${QUOTE}\\s*:`).test(text)) n++;
  }
  return n;
}

export interface Verdict {
  blocked: boolean;
  reason?: string;
}

/**
 * Decide whether `text`, written to `path`, is an unmarked capture.
 * Heuristic by design: a bare mention of the assignment (a comment, a parser
 * error message, a tiny test string) is allowed; an assignment followed by an
 * object carrying at least three real lesson keys is a capture.
 * Markdown files are exempt because docs and specs describe the page shape.
 */
export function checkContent(text: string, path = ""): Verdict {
  if (/\.(md|markdown)$/i.test(path)) return { blocked: false };
  if (!ASSIGNS_OBJECT.test(text)) return { blocked: false };
  if (FIXTURE_MARKER.test(text)) return { blocked: false };
  if (lessonKeyCount(text) < 3) return { blocked: false };
  return {
    blocked: true,
    reason:
      `Blocked: ${path || "this content"} looks like a real Trinket lesson capture ` +
      `(a trinketObject assignment with lesson fields and no "__fixture": true marker). ` +
      `The repo must not contain real Trinket lessons. Write an original fixture with ` +
      `"__fixture": true instead.`,
  };
}

/** Files larger than this are binary or vendored; the rule isn't applied to them. */
export const MAX_SCANNED_BYTES = 2 * 1024 * 1024;

/** True when the bytes look like text (no NUL byte in the first 8 KB). */
export function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8192);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return false;
  return true;
}

/** Applies the rule to many files. `read` returns the bytes of a path, or undefined if unreadable. */
export function checkFiles(
  paths: readonly string[],
  read: (path: string) => Uint8Array | undefined,
): { path: string; reason: string }[] {
  const out: { path: string; reason: string }[] = [];
  for (const path of paths) {
    const bytes = read(path);
    if (bytes === undefined || bytes.length > MAX_SCANNED_BYTES || !looksLikeText(bytes)) continue;
    const v = checkContent(new TextDecoder().decode(bytes), path);
    if (v.blocked) out.push({ path, reason: v.reason ?? "unmarked capture" });
  }
  return out;
}
