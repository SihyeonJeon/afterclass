/**
 * PostToolUse hook for the shell tool. Most edits in later sessions went through shell commands
 * (`sed -i`, `cat >`, Python scripts), which are neither a save event nor a write-tool call, so the
 * save hook and the write guard never saw them. This hook runs after each shell command and:
 *
 *  1. lists the files git knows about, tracked or not and not ignored (`git ls-files -co`), with a
 *     size-and-mtime signature each, and compares with the list stored last time in
 *     `.kiro/hooks/.tree-state.json` (gitignored);
 *  2. applies the capture rule to every file that was created or changed (any directory), and
 *     reports an unmarked real-looking capture;
 *  3. runs the related Vitest files when something under `core/src`, `app/src` or `tests/` changed.
 *
 * The first run records a baseline and runs nothing. Exit 0 prints a summary to the agent; exit 1
 * puts the failure on stderr. The command has already run, so this hook reports; the pre-commit
 * check refuses the commit.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { checkFiles } from "./capture-rule";
import { appendRun, isMain, parseEvent, readStdin, REPO_ROOT, stripAnsi } from "./hook-log";
import { diffSnapshots, isWatched, signature, targetsFor, touched, type Snapshot } from "./tree-watch";

export const HOOK_NAME = "after-shell";

export function statePath(): string {
  return process.env.TREE_STATE_FILE ?? resolve(REPO_ROOT, ".kiro", "hooks", ".tree-state.json");
}

/** Files git knows about (tracked, or untracked and not ignored), repo-relative. */
export function listFiles(root = REPO_ROOT): string[] {
  const r = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return [];
  return r.stdout.split("\0").filter((p) => p !== "");
}

export function takeSnapshot(root = REPO_ROOT): Snapshot {
  const snap: Record<string, string> = {};
  for (const p of listFiles(root)) {
    try {
      const st = statSync(resolve(root, p));
      if (st.isFile()) snap[p] = signature(st.size, st.mtimeMs);
    } catch {
      // deleted between the listing and the stat
    }
  }
  return snap;
}

export function loadState(file = statePath()): Snapshot | undefined {
  try {
    const v: unknown = JSON.parse(readFileSync(file, "utf8"));
    return v !== null && typeof v === "object" ? (v as Snapshot) : undefined;
  } catch {
    return undefined;
  }
}

export function saveState(snap: Snapshot, file = statePath()): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(snap));
}

function listTests(snap: Snapshot): string[] {
  return Object.keys(snap).filter((p) => /^tests\/.+\.test\.ts$/.test(p));
}

async function main(): Promise<void> {
  const event = parseEvent(await readStdin());
  const trigger = typeof event.hook_event_name === "string" ? event.hook_event_name : "PostToolUse";
  const now = takeSnapshot();
  const before = loadState();
  saveState(now);
  if (before === undefined) {
    appendRun(HOOK_NAME, trigger, `baseline files=${Object.keys(now).length}`);
    process.stdout.write(`after-shell: recorded a baseline of ${Object.keys(now).length} files. Tests run from the next change on.\n`);
    return;
  }
  const diff = diffSnapshots(before, now);
  const files = touched(diff);
  if (files.length === 0 && diff.removed.length === 0) {
    appendRun(HOOK_NAME, trigger, "no-change");
    return;
  }
  const summary = `changed=${files.length} removed=${diff.removed.length}`;

  const flagged = checkFiles(files, (p) => {
    try {
      return readFileSync(resolve(REPO_ROOT, p));
    } catch {
      return undefined;
    }
  });
  if (flagged.length > 0) {
    appendRun("guard-trinket-capture", trigger, `flagged-after-shell ${flagged.map((f) => f.path).join(",")}`);
    process.stderr.write(
      `${flagged.map((f) => `${f.path}: ${f.reason}`).join("\n")}\n` +
        "A shell command wrote this file. Remove it or add \"__fixture\": true before committing; the pre-commit check will refuse it.\n",
    );
    process.exit(2);
  }

  const watched = files.filter(isWatched);
  if (watched.length === 0) {
    appendRun(HOOK_NAME, trigger, `${summary} tests=none-related`);
    process.stdout.write(`after-shell: ${summary}; no file under core/src, app/src or tests/ changed, so no tests ran.\n`);
    return;
  }
  const targets = targetsFor(watched, listTests(now));
  if (targets.length === 0) {
    appendRun(HOOK_NAME, trigger, `${summary} tests=no-automatic-target files=${watched.join(",")}`);
    process.stdout.write(`after-shell: ${summary}; ${watched.join(", ")} has no automatic test target (browser checks run by hand).\n`);
    return;
  }
  const run = spawnSync(resolve(REPO_ROOT, "node_modules/.bin/vitest"), ["--run", ...targets], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 240_000,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
  });
  const out = stripAnsi(`${run.stdout ?? ""}${run.stderr ?? ""}`);
  const tests = /\n\s*Tests\s+(.*)/.exec(out)?.[1]?.trim() ?? "no summary";
  const list = watched.length <= 4 ? watched.join(",") : `${watched.slice(0, 4).join(",")},+${watched.length - 4}`;
  const ran = targets.join(",");
  if (run.status === 0) {
    appendRun(HOOK_NAME, trigger, `pass ${summary} files=${list} ran=${ran} tests=${tests}`);
    process.stdout.write(`after-shell: vitest PASS after a shell command changed ${list} (ran ${ran}): ${tests}\n`);
    return;
  }
  appendRun(HOOK_NAME, trigger, `FAIL ${summary} files=${list} ran=${ran} tests=${tests}`);
  process.stderr.write(`after-shell: vitest FAIL after a shell command changed ${list} (ran ${ran})\n${out.split("\n").slice(-40).join("\n")}\n`);
  process.exit(1);
}

if (isMain(import.meta.url)) {
  main().catch((err: unknown) => {
    appendRun(HOOK_NAME, "PostToolUse", `error ${String(err)}`);
    process.stderr.write(`after-shell error: ${String(err)}\n`);
    process.exit(1);
  });
}
