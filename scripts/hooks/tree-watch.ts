/**
 * The pure part of the shell hook: what changed in the working tree since the last look, and which
 * Vitest targets relate to the change. The I/O part is in `after-shell.ts`.
 *
 * A "signature" is `<size>-<mtime in whole ms>`. It is cheaper than hashing every file after each
 * shell command and is enough to notice a write, including one made by `sed -i`, `cat >`, a Python
 * script or `git checkout`.
 */
import { posix } from "node:path";

/** Roots whose changes trigger tests. */
export const WATCHED_ROOTS = ["core/src/", "app/src/", "tests/"] as const;

export type Snapshot = Readonly<Record<string, string>>;

export interface Diff {
  added: string[];
  changed: string[];
  removed: string[];
}

export function signature(size: number, mtimeMs: number): string {
  return `${size}-${Math.floor(mtimeMs)}`;
}

export function diffSnapshots(before: Snapshot, after: Snapshot): Diff {
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  for (const [path, sig] of Object.entries(after)) {
    const old = before[path];
    if (old === undefined) added.push(path);
    else if (old !== sig) changed.push(path);
  }
  for (const path of Object.keys(before)) if (after[path] === undefined) removed.push(path);
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
}

/** Paths that were created or modified (not removed). */
export function touched(d: Diff): string[] {
  return [...d.added, ...d.changed].sort();
}

export function isWatched(path: string): boolean {
  return WATCHED_ROOTS.some((r) => path.startsWith(r)) && /\.(ts|tsx|css|html|json)$/.test(path);
}

/**
 * Vitest targets for one changed path, given the test files that exist.
 * - `tests/**\/x.test.ts`  -> itself
 * - `core/src/x.ts`        -> `tests/core/x.*.test.ts` (or `x.test.ts`), else the whole `tests/core`
 * - `app/src/**\/x.ts`     -> `tests/app/x.test.ts` (or `x.*.test.ts`), else the whole `tests/app`
 * - `tests/<dir>/helper`   -> `tests/<dir>/<stem>.test.ts` if it exists, else the whole `tests/<dir>`
 * - `tests/fixtures/**`    -> `tests/core`
 * - `tests/e2e/**`         -> nothing (browser checks run by hand)
 * Returns `[]` when the path is outside the watched roots or has no automatic target.
 */
export function testsFor(path: string, existing: readonly string[]): string[] {
  if (!isWatched(path)) return [];
  if (/^tests\/.+\.test\.ts$/.test(path)) return [path];
  const stem = posix.basename(path).replace(/\.[^.]+$/, "");
  const siblings = (dir: string): string[] =>
    existing.filter((t) => t.startsWith(`${dir}/`) && (posix.basename(t) === `${stem}.test.ts` || posix.basename(t).startsWith(`${stem}.`) && t.endsWith(".test.ts")));
  const pick = (dir: string): string[] => {
    const found = siblings(dir);
    return found.length > 0 ? found : [dir];
  };
  if (path.startsWith("core/src/")) return pick("tests/core");
  if (path.startsWith("app/src/")) return pick("tests/app");
  const dir = /^tests\/([^/]+)\//.exec(path)?.[1];
  if (dir === undefined) return [];
  if (dir === "e2e") return [];
  if (dir === "fixtures") return ["tests/core"];
  return pick(`tests/${dir}`);
}

/** The union of targets. A directory target absorbs the files inside it. */
export function targetsFor(paths: readonly string[], existing: readonly string[]): string[] {
  const all = new Set<string>();
  for (const p of paths) for (const t of testsFor(p, existing)) all.add(t);
  const dirs = [...all].filter((t) => !t.endsWith(".ts"));
  return [...all].filter((t) => t.endsWith(".ts") ? !dirs.some((d) => t.startsWith(`${d}/`)) : true).sort();
}
