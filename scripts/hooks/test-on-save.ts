/**
 * PostFileSave hook: run the Vitest files related to a saved file under
 * `core/src/` or `tests/core/`; fall back to the whole core suite when no
 * mapping is possible. Exit 1 with the failing output on stderr when tests fail.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { isAbsolute, posix, relative, resolve, sep } from "node:path";
import { appendRun, isMain, parseEvent, readStdin, REPO_ROOT, stripAnsi } from "./hook-log";

export const HOOK_NAME = "test-core-on-save";
export const CORE_SUITE = "tests/core";

/** Where the saved file's path may sit in the event JSON (the CLI docs do not pin it down). */
export function extractPath(event: Record<string, unknown>): string | undefined {
  const candidates: unknown[] = [event.file_path, event.filePath, event.path, event.file];
  const input = event.tool_input;
  if (input !== null && typeof input === "object") {
    const rec = input as Record<string, unknown>;
    candidates.push(rec.path, rec.file_path);
  }
  return candidates.find((c): c is string => typeof c === "string" && c.length > 0);
}

/** Normalise to a repo-relative POSIX path, or undefined when outside the repo. */
export function toRepoPath(file: string, root = REPO_ROOT): string | undefined {
  const abs = isAbsolute(file) ? file : resolve(root, file);
  const rel = relative(root, abs);
  if (rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return rel.split(sep).join("/");
}

/**
 * Map a repo-relative path to the Vitest targets to run.
 * - tests/core/x.test.ts       -> itself
 * - core/src/x.ts              -> tests/core/x.*.test.ts, or the whole suite if none exist
 * - anything else              -> the whole suite
 */
export function testsFor(repoPath: string | undefined, coreTests: readonly string[]): string[] {
  if (repoPath === undefined) return [CORE_SUITE];
  if (/^tests\/core\/.+\.test\.ts$/.test(repoPath)) return [repoPath];
  const m = /^core\/src\/(.+)\.ts$/.exec(repoPath);
  if (m?.[1] !== undefined) {
    const stem = m[1];
    const related = coreTests.filter((t) => {
      const base = posix.basename(t);
      return base.startsWith(`${stem}.`) && base.endsWith(".test.ts");
    });
    if (related.length > 0) return related;
  }
  return [CORE_SUITE];
}

function listCoreTests(root = REPO_ROOT): string[] {
  try {
    return readdirSync(resolve(root, CORE_SUITE))
      .filter((f) => f.endsWith(".test.ts"))
      .map((f) => `${CORE_SUITE}/${f}`);
  } catch {
    return [];
  }
}

async function main(): Promise<void> {
  const event = parseEvent(await readStdin());
  const trigger = typeof event.hook_event_name === "string" ? event.hook_event_name : "PostFileSave";
  const raw = extractPath(event);
  const repoPath = raw === undefined ? undefined : toRepoPath(raw);
  const targets = testsFor(repoPath, listCoreTests());
  const label = repoPath ?? `unknown(keys=${Object.keys(event).join(",")})`;

  const run = spawnSync(resolve(REPO_ROOT, "node_modules/.bin/vitest"), ["--run", ...targets], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 240_000,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
  });
  const out = stripAnsi(`${run.stdout ?? ""}${run.stderr ?? ""}`);
  const files = /Test Files\s+(.*)/.exec(out)?.[1]?.trim() ?? "no summary";
  const tests = /\n\s*Tests\s+(.*)/.exec(out)?.[1]?.trim() ?? "no summary";
  const scope = targets.length === 1 && targets[0] === CORE_SUITE ? "core suite" : targets.join(",");

  if (run.status === 0) {
    appendRun(HOOK_NAME, trigger, `pass saved=${label} ran=${scope} tests=${tests}`);
    process.stdout.write(`vitest PASS after saving ${label} (${scope}): ${tests}\n`);
    return;
  }
  appendRun(HOOK_NAME, trigger, `FAIL saved=${label} ran=${scope} files=${files} tests=${tests}`);
  process.stderr.write(`vitest FAIL after saving ${label} (${scope})\n${out.split("\n").slice(-40).join("\n")}\n`);
  process.exit(1);
}

if (isMain(import.meta.url)) {
  main().catch((err: unknown) => {
    appendRun(HOOK_NAME, "PostFileSave", `error ${String(err)}`);
    process.stderr.write(`test-on-save error: ${String(err)}\n`);
    process.exit(1);
  });
}
