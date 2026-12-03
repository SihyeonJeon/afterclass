/**
 * Stop hook: run `npm run typecheck` when the agent finishes its turn and
 * print a single result line.
 */
import { spawnSync } from "node:child_process";
import { appendRun, isMain, parseEvent, readStdin, REPO_ROOT } from "./hook-log";

export const HOOK_NAME = "typecheck-on-stop";

/** One-line summary of a `tsc --noEmit` run. */
export function summarize(status: number | null, output: string): string {
  if (status === 0) return "typecheck: PASS";
  const errors = output.split("\n").filter((l) => /error TS\d+/.test(l)).length;
  return errors > 0 ? `typecheck: FAIL (${errors} error${errors === 1 ? "" : "s"})` : "typecheck: FAIL (no tsc output; see npm run typecheck)";
}

async function main(): Promise<void> {
  const event = parseEvent(await readStdin());
  const trigger = typeof event.hook_event_name === "string" ? event.hook_event_name : "Stop";
  const run = spawnSync("npm", ["run", "--silent", "typecheck"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 120_000,
  });
  const line = summarize(run.status, `${run.stdout ?? ""}${run.stderr ?? ""}`);
  appendRun(HOOK_NAME, trigger, line);
  process.stdout.write(`${line}\n`);
}

if (isMain(import.meta.url)) {
  main().catch((err: unknown) => {
    appendRun(HOOK_NAME, "Stop", `error ${String(err)}`);
    process.stdout.write(`typecheck: error running hook (${String(err)})\n`);
  });
}
