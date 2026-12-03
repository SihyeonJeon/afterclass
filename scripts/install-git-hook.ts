/**
 * Installs the capture check as a git pre-commit hook (`npm run prepare`, which `npm install` runs).
 * It never overwrites a pre-commit hook that this script did not write, and it never fails the
 * install: any problem is printed and the exit code stays 0.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO_ROOT } from "./hooks/hook-log";

export const HOOK_MARKER = "# afterclass-capture-check";

export const HOOK_TEXT = `#!/bin/sh
${HOOK_MARKER}
# Refuses a commit that stages an unmarked real-looking Trinket capture (scripts/hooks/guard-staged.ts).
root="$(git rev-parse --show-toplevel)"
exec "$root/node_modules/.bin/tsx" "$root/scripts/hooks/guard-staged.ts"
`;

export type InstallResult = "installed" | "updated" | "kept-existing" | "no-git";

export function installPreCommit(root = REPO_ROOT): InstallResult {
  const r = spawnSync("git", ["rev-parse", "--git-path", "hooks"], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) return "no-git";
  const raw = r.stdout.trim();
  const dir = isAbsolute(raw) ? raw : resolve(root, raw);
  const file = resolve(dir, "pre-commit");
  let result: InstallResult = "installed";
  if (existsSync(file)) {
    if (!readFileSync(file, "utf8").includes(HOOK_MARKER)) return "kept-existing";
    result = "updated";
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, HOOK_TEXT);
  chmodSync(file, 0o755);
  return result;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = installPreCommit();
    const said: Record<InstallResult, string> = {
      installed: "Installed the capture check as .git/hooks/pre-commit.",
      updated: "Updated the capture check in .git/hooks/pre-commit.",
      "kept-existing": "Kept the existing .git/hooks/pre-commit (it isn't ours). Add scripts/hooks/guard-staged.ts to it by hand.",
      "no-git": "No git repository here, so no pre-commit check was installed.",
    };
    console.log(said[result]);
  } catch (e) {
    console.log(`Could not install the pre-commit check: ${String(e)}`);
  }
}
