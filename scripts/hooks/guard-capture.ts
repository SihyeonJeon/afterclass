/**
 * PreToolUse hook: refuse file writes whose content looks like a real Trinket
 * lesson capture, i.e. a `trinketObject` assignment holding a lesson-shaped
 * object without the project's `"__fixture": true` marker.
 *
 * Steering rule enforced: "No real Trinket lessons anywhere in the repo."
 *
 * Exit 0 = allow. Exit 2 with a reason on stderr = block the tool call.
 */
import { appendRun, isMain, parseEvent, readStdin } from "./hook-log";

export const HOOK_NAME = "guard-trinket-capture";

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
 * Decide whether `text`, about to be written to `path`, is an unmarked capture.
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

/** Argument names the built-in write tools use for the text they write. */
const CONTENT_KEYS = ["text", "content", "newStr", "new_str", "file_text", "fileText", "new_string"];

export function extractWrite(event: Record<string, unknown>): { path: string; text: string } {
  const input = event.tool_input;
  if (input === null || typeof input !== "object") return { path: "", text: "" };
  const rec = input as Record<string, unknown>;
  const path = typeof rec.path === "string" ? rec.path : typeof rec.file_path === "string" ? rec.file_path : "";
  const parts: string[] = [];
  for (const key of CONTENT_KEYS) {
    const v = rec[key];
    if (typeof v === "string") parts.push(v);
  }
  return { path, text: parts.join("\n") };
}

async function main(): Promise<void> {
  const event = parseEvent(await readStdin());
  const trigger = typeof event.hook_event_name === "string" ? event.hook_event_name : "PreToolUse";
  const tool = typeof event.tool_name === "string" ? event.tool_name : "unknown-tool";
  const { path, text } = extractWrite(event);
  const verdict = checkContent(text, path);
  if (verdict.blocked) {
    appendRun(HOOK_NAME, trigger, `blocked tool=${tool} path=${path}`);
    process.stderr.write(`${verdict.reason}\n`);
    process.exit(2);
  }
  appendRun(HOOK_NAME, trigger, `allowed tool=${tool} path=${path}`);
}

if (isMain(import.meta.url)) {
  main().catch((err: unknown) => {
    // A crash in the guard must not silently allow nor wedge writes: allow, but say so.
    appendRun(HOOK_NAME, "PreToolUse", `error ${String(err)}`);
    process.stderr.write(`guard-capture error: ${String(err)}\n`);
  });
}
