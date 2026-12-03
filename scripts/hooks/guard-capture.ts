/**
 * PreToolUse hook: refuse file writes whose content looks like a real Trinket
 * lesson capture, i.e. a `trinketObject` assignment holding a lesson-shaped
 * object without the project's `"__fixture": true` marker.
 *
 * Steering rule enforced: "No real Trinket lessons anywhere in the repo."
 *
 * Exit 0 = allow. Exit 2 with a reason on stderr = block the tool call.
 */
import { checkContent } from "./capture-rule";
import { appendRun, isMain, parseEvent, readStdin } from "./hook-log";

export const HOOK_NAME = "guard-trinket-capture";

// The rule itself is shared with the shell hook and the pre-commit check.
export { checkContent, type Verdict } from "./capture-rule";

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
