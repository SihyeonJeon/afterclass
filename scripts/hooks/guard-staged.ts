/**
 * Git pre-commit check: apply the capture rule to the staged content of every added, copied or
 * modified file and refuse the commit when one is an unmarked real-looking capture. This covers
 * files written by any route (write tool, shell command, an editor), unlike the Kiro hooks.
 * Installed as `.git/hooks/pre-commit` by `scripts/install-git-hook.ts` (`npm run prepare`).
 * `git commit --no-verify` skips it, as it skips any pre-commit hook.
 */
import { spawnSync } from "node:child_process";
import { checkFiles } from "./capture-rule";
import { appendRun, isMain, REPO_ROOT } from "./hook-log";

export const HOOK_NAME = "guard-staged";

export function stagedPaths(root = REPO_ROOT): string[] {
  const r = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM", "-z"], { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\0").filter((p) => p !== "") : [];
}

export function stagedBytes(path: string, root = REPO_ROOT): Uint8Array | undefined {
  const r = spawnSync("git", ["show", `:${path}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? new Uint8Array(r.stdout) : undefined;
}

export function main(): number {
  const paths = stagedPaths();
  const bad = checkFiles(paths, (p) => stagedBytes(p));
  if (bad.length === 0) {
    appendRun(HOOK_NAME, "pre-commit", `allowed staged=${paths.length}`);
    return 0;
  }
  appendRun(HOOK_NAME, "pre-commit", `refused ${bad.map((b) => b.path).join(",")}`);
  process.stderr.write(
    `Commit refused by the capture check:\n${bad.map((b) => `  ${b.path}`).join("\n")}\n` +
      'Each file holds a trinketObject assignment with lesson fields and no "__fixture": true marker. ' +
      "Real Trinket lessons must not enter the repository. Unstage them with git restore --staged <file>.\n",
  );
  return 1;
}

if (isMain(import.meta.url)) process.exit(main());
