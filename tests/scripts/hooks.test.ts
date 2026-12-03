import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import fc from "fast-check";
import { checkContent, extractWrite } from "../../scripts/hooks/guard-capture";
import { appendRun, formatRunLine, REPO_ROOT } from "../../scripts/hooks/hook-log";
import { extractPath, testsFor, toRepoPath } from "../../scripts/hooks/test-on-save";
import { summarize } from "../../scripts/hooks/typecheck-on-stop";

// Built by concatenation so this file does not itself contain the guarded pattern.
const ASSIGN = "trinket" + "Object = ";
const lessonObject = (extra = "") =>
  `{"id": 1, "code": "print('hi')", "lang": "python", "name": "demo", "lastUpdated": "2020-01-01"${extra}}`;
const page = (extra = "") => `<html><script>${ASSIGN}${lessonObject(extra)};\ndraftObject = undefined;</script></html>`;

describe("guard-capture checkContent", () => {
  it("blocks a lesson-shaped capture without the fixture marker", () => {
    const v = checkContent(page(), "tests/fixtures/a.html");
    expect(v.blocked).toBe(true);
    expect(v.reason).toContain("tests/fixtures/a.html");
  });

  it("blocks when whitespace around = varies and the JSON is HTML-escaped", () => {
    const escaped = `${"trinket" + "Object"}\n  =  {&quot;id&quot;: 1, &quot;code&quot;: &quot;x&quot;, &quot;lang&quot;: &quot;python&quot;}`;
    expect(checkContent(escaped, "x.html").blocked).toBe(true);
  });

  it("allows a capture that carries the marker (plain and escaped forms)", () => {
    expect(checkContent(page(', "__fixture": true'), "f.html").blocked).toBe(false);
    expect(checkContent(page(', "__fixture":true'), "f.html").blocked).toBe(false);
    const esc = page().replace(/"/g, "&quot;").replace("{&quot;id", '{&quot;__fixture&quot;: true, &quot;id');
    expect(checkContent(esc, "f.html").blocked).toBe(false);
  });

  it("does not accept a marker set to false", () => {
    expect(checkContent(page(', "__fixture": false'), "f.html").blocked).toBe(true);
  });

  it("allows bare mentions: comments, tiny test strings, comparisons", () => {
    expect(checkContent(`// finds ${ASSIGN}{ ...JSON... };`, "core/src/x.ts").blocked).toBe(false);
    expect(checkContent(`extractLesson('<script>${ASSIGN}{"code": "a;}";')`, "t.ts").blocked).toBe(false);
    expect(checkContent(`if (trinket${"Object"} === {"id":1,"code":2,"lang":3}) {}`, "t.ts").blocked).toBe(false);
    expect(checkContent("print('hello')", "main.py").blocked).toBe(false);
  });

  it("exempts Markdown, which documents the page shape", () => {
    expect(checkContent(page(), "docs/notes.md").blocked).toBe(false);
  });

  it("never throws and always returns a boolean for arbitrary input", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (text, path) => {
        expect(typeof checkContent(text, path).blocked).toBe("boolean");
      }),
    );
  });

  it("without the assignment, never blocks (property)", () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        fc.pre(!/trinketObject/.test(text));
        expect(checkContent(text, "a.html").blocked).toBe(false);
      }),
    );
  });
});

describe("guard-capture extractWrite", () => {
  it("reads fs_write and str_replace shaped inputs", () => {
    expect(extractWrite({ tool_input: { path: "a.txt", text: "T" } })).toEqual({ path: "a.txt", text: "T" });
    expect(extractWrite({ tool_input: { path: "a.txt", oldStr: "o", newStr: "N" } })).toEqual({ path: "a.txt", text: "N" });
  });
  it("tolerates missing or odd tool_input", () => {
    expect(extractWrite({})).toEqual({ path: "", text: "" });
    expect(extractWrite({ tool_input: "x" })).toEqual({ path: "", text: "" });
  });
});

describe("guard-capture as a process", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });
  const run = (event: unknown) => {
    dir = mkdtempSync(join(tmpdir(), "hook-test-"));
    const log = join(dir, "runs.log");
    const r = spawnSync("node_modules/.bin/tsx", ["scripts/hooks/guard-capture.ts"], {
      input: JSON.stringify(event),
      encoding: "utf8",
      env: { ...process.env, HOOK_RUNS_LOG: log },
    });
    return { status: r.status, stderr: r.stderr, log: readFileSync(log, "utf8") };
  };

  it("exits 2 and logs 'blocked' for an unmarked capture", () => {
    const r = run({ hook_event_name: "PreToolUse", tool_name: "fs_write", tool_input: { path: "x.html", text: page() } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("real Trinket lesson");
    expect(r.log).toMatch(/^\S+ guard-trinket-capture PreToolUse blocked tool=fs_write path=x\.html\n$/);
  });

  it("exits 0 and logs 'allowed' for a marked fixture", () => {
    const r = run({ hook_event_name: "PreToolUse", tool_name: "fs_write", tool_input: { path: "x.html", text: page(', "__fixture": true') } });
    expect(r.status).toBe(0);
    expect(r.log).toContain("allowed");
  });

  it("allows on malformed stdin instead of wedging writes", () => {
    dir = mkdtempSync(join(tmpdir(), "hook-test-"));
    const r = spawnSync("node_modules/.bin/tsx", ["scripts/hooks/guard-capture.ts"], {
      input: "not json",
      encoding: "utf8",
      env: { ...process.env, HOOK_RUNS_LOG: join(dir, "runs.log") },
    });
    expect(r.status).toBe(0);
  });
});

describe("hook log", () => {
  it("formats one line: ISO time, name, trigger, outcome", () => {
    const line = formatRunLine("n", "PreToolUse", "multi\nline  outcome", new Date("2026-12-03T12:00:00.000Z"));
    expect(line).toBe("2026-12-03T12:00:00.000Z n PreToolUse multi line outcome\n");
  });
  it("appends to HOOK_RUNS_LOG", () => {
    const dir = mkdtempSync(join(tmpdir(), "hook-log-"));
    const file = join(dir, "l.log");
    const prev = process.env.HOOK_RUNS_LOG;
    process.env.HOOK_RUNS_LOG = file;
    try {
      appendRun("a", "Stop", "ok");
      appendRun("b", "Stop", "ok");
      expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(2);
    } finally {
      if (prev === undefined) delete process.env.HOOK_RUNS_LOG;
      else process.env.HOOK_RUNS_LOG = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("test-on-save mapping", () => {
  const tests = ["tests/core/extract.property.test.ts", "tests/core/extract.regression.test.ts", "tests/core/fidelity.test.ts"];
  it("maps a source file to its related tests", () => {
    expect(testsFor("core/src/extract.ts", tests)).toEqual([tests[0], tests[1]]);
    expect(testsFor("core/src/fidelity.ts", tests)).toEqual([tests[2]]);
  });
  it("maps a test file to itself", () => {
    expect(testsFor("tests/core/fidelity.test.ts", tests)).toEqual(["tests/core/fidelity.test.ts"]);
  });
  it("falls back to the whole core suite", () => {
    expect(testsFor("core/src/types.ts", tests)).toEqual(["tests/core"]);
    expect(testsFor(undefined, tests)).toEqual(["tests/core"]);
    expect(testsFor("tests/core/helper.ts", tests)).toEqual(["tests/core"]);
  });
  it("finds the path in several event shapes and normalises it", () => {
    expect(extractPath({ file_path: "a" })).toBe("a");
    expect(extractPath({ tool_input: { path: "b" } })).toBe("b");
    expect(extractPath({ cwd: "/x" })).toBeUndefined();
    expect(toRepoPath("/repo/core/src/a.ts", "/repo")).toBe("core/src/a.ts");
    expect(toRepoPath("core/src/a.ts", "/repo")).toBe("core/src/a.ts");
    expect(toRepoPath("/elsewhere/a.ts", "/repo")).toBeUndefined();
  });
});

describe("typecheck-on-stop summarize", () => {
  it("gives one line", () => {
    expect(summarize(0, "")).toBe("typecheck: PASS");
    expect(summarize(2, "a.ts(1,1): error TS2322: x\nb.ts(2,2): error TS1005: y")).toBe("typecheck: FAIL (2 errors)");
    expect(summarize(2, "a.ts(1,1): error TS2322: x")).toBe("typecheck: FAIL (1 error)");
    expect(summarize(null, "")).not.toContain("\n");
  });
});

describe("hook log paths", () => {
  it("logs repository-relative paths", () => {
    const line = formatRunLine("g", "PreToolUse", `allowed tool=x path=${REPO_ROOT}/core/src/a.ts`);
    expect(line).toContain("path=core/src/a.ts");
    expect(line).not.toContain(REPO_ROOT);
  });
});

// ---- shell hook, shared capture rule, pre-commit check (Requirement 41) ----
import { mkdirSync, writeFileSync, existsSync, statSync } from "node:fs";
import { checkFiles } from "../../scripts/hooks/capture-rule";
import { diffSnapshots, signature, targetsFor, testsFor as watchedTestsFor, touched } from "../../scripts/hooks/tree-watch";
import { takeSnapshot } from "../../scripts/hooks/after-shell";
import { HOOK_MARKER, installPreCommit } from "../../scripts/install-git-hook";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

describe("capture rule over files", () => {
  it("flags an unmarked capture in any file type and passes a marked one", () => {
    const files: Record<string, Uint8Array> = {
      "a.html": enc(page()),
      "b.html": enc(page(', "__fixture": true')),
      "c.bin": new Uint8Array([0, 1, 2, ...enc(page())]),
      "d.md": enc(page()),
    };
    const bad = checkFiles(Object.keys(files), (p) => files[p]);
    expect(bad.map((b) => b.path)).toEqual(["a.html"]);
  });

  it("skips unreadable and oversized files", () => {
    expect(checkFiles(["x"], () => undefined)).toEqual([]);
    expect(checkFiles(["x.html"], () => new Uint8Array(3 * 1024 * 1024).fill(97))).toEqual([]);
  });
});

describe("tree-watch", () => {
  const existing = [
    "tests/core/extract.property.test.ts",
    "tests/core/extract.regression.test.ts",
    "tests/app/lesson.test.ts",
    "tests/app/wording.test.ts",
    "tests/scripts/hooks.test.ts",
  ];

  it("compares two snapshots", () => {
    const before = { a: "1-1", b: "2-2", c: "3-3" };
    const after = { a: "1-1", b: "2-9", d: "4-4" };
    expect(diffSnapshots(before, after)).toEqual({ added: ["d"], changed: ["b"], removed: ["c"] });
    expect(touched(diffSnapshots(before, after))).toEqual(["b", "d"]);
    expect(signature(10, 1234.9)).toBe("10-1234");
  });

  it("maps a changed file to the related tests", () => {
    expect(watchedTestsFor("core/src/extract.ts", existing)).toEqual(["tests/core/extract.property.test.ts", "tests/core/extract.regression.test.ts"]);
    expect(watchedTestsFor("core/src/limits.ts", existing)).toEqual(["tests/core"]);
    expect(watchedTestsFor("app/src/ui/lesson.ts", existing)).toEqual(["tests/app/lesson.test.ts"]);
    expect(watchedTestsFor("app/src/ui/paste.ts", existing)).toEqual(["tests/app"]);
    expect(watchedTestsFor("tests/app/wording-rules.ts", existing)).toEqual(["tests/app"]);
    expect(watchedTestsFor("tests/scripts/hooks.test.ts", existing)).toEqual(["tests/scripts/hooks.test.ts"]);
    expect(watchedTestsFor("tests/fixtures/index.ts", existing)).toEqual(["tests/core"]);
    expect(watchedTestsFor("tests/e2e/verify-app.ts", existing)).toEqual([]);
    expect(watchedTestsFor("docs/kiro-hooks.md", existing)).toEqual([]);
    expect(watchedTestsFor("scripts/hooks/after-shell.ts", existing)).toEqual([]);
  });

  it("lets a directory target absorb the files inside it", () => {
    expect(targetsFor(["core/src/limits.ts", "core/src/extract.ts"], existing)).toEqual(["tests/core"]);
    expect(targetsFor(["app/src/ui/lesson.ts", "tests/scripts/hooks.test.ts"], existing)).toEqual(["tests/app/lesson.test.ts", "tests/scripts/hooks.test.ts"]);
  });

  it("never throws and always returns paths from the input or a known directory", () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { maxLength: 8 }), (paths) => {
        const out = targetsFor(paths, existing);
        for (const t of out) expect(t.startsWith("tests/")).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});

describe("git: snapshot and pre-commit install (in a temporary repository)", () => {
  const dirs: string[] = [];
  const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });
  const repo = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "hooks-git-"));
    dirs.push(dir);
    git(dir, "init", "-q");
    git(dir, "config", "user.email", "t@example.invalid");
    git(dir, "config", "user.name", "t");
    return dir;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("sees a file written by a shell command, tracked or not, and skips ignored files", () => {
    const dir = repo();
    writeFileSync(join(dir, ".gitignore"), "ignored/\n");
    mkdirSync(join(dir, "core/src"), { recursive: true });
    mkdirSync(join(dir, "ignored"), { recursive: true });
    writeFileSync(join(dir, "core/src/a.ts"), "export const a = 1;\n");
    const before = takeSnapshot(dir);
    expect(Object.keys(before)).toContain("core/src/a.ts");
    spawnSync("sh", ["-c", "echo 'export const a = 2;' > core/src/a.ts && echo x > core/src/b.ts && echo y > ignored/c.ts"], { cwd: dir });
    const diff = diffSnapshots(before, takeSnapshot(dir));
    expect(diff.added).toEqual(["core/src/b.ts"]);
    expect(diff.changed).toEqual(["core/src/a.ts"]);
  });

  it("installs the pre-commit check, updates its own file and keeps one it didn't write", () => {
    const dir = repo();
    expect(installPreCommit(dir)).toBe("installed");
    const file = join(dir, ".git", "hooks", "pre-commit");
    expect(readFileSync(file, "utf8")).toContain(HOOK_MARKER);
    expect(statSync(file).mode & 0o111).not.toBe(0);
    expect(installPreCommit(dir)).toBe("updated");
    writeFileSync(file, "#!/bin/sh\necho mine\n");
    expect(installPreCommit(dir)).toBe("kept-existing");
    expect(readFileSync(file, "utf8")).toContain("echo mine");
    expect(installPreCommit(join(tmpdir(), "no-such-dir-for-hooks"))).toBe("no-git");
    expect(existsSync(file)).toBe(true);
  });

  it("refuses a commit that stages an unmarked capture and accepts a marked one", () => {
    const dir = repo();
    mkdirSync(join(dir, "scripts", "hooks"), { recursive: true });
    mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true });
    // The installed hook calls <root>/node_modules/.bin/tsx and <root>/scripts/hooks/guard-staged.ts.
    spawnSync("ln", ["-s", join(REPO_ROOT, "node_modules", ".bin", "tsx"), join(dir, "node_modules", ".bin", "tsx")]);
    spawnSync("cp", [join(REPO_ROOT, "scripts", "hooks", "guard-staged.ts"), join(REPO_ROOT, "scripts", "hooks", "capture-rule.ts"), join(REPO_ROOT, "scripts", "hooks", "hook-log.ts"), join(dir, "scripts", "hooks")]);
    installPreCommit(dir);
    const env = { ...process.env, HOOK_RUNS_LOG: join(dir, "runs.log") };
    const commit = (): { status: number | null; stderr: string } => {
      const r = spawnSync("git", ["commit", "-m", "x"], { cwd: dir, encoding: "utf8", env });
      return { status: r.status, stderr: r.stderr + r.stdout };
    };
    writeFileSync(join(dir, "real.html"), page());
    git(dir, "add", "real.html");
    const refused = commit();
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain("real.html");
    expect(readFileSync(join(dir, "runs.log"), "utf8")).toMatch(/guard-staged pre-commit refused real\.html/);
    writeFileSync(join(dir, "real.html"), page(', "__fixture": true'));
    git(dir, "add", "real.html");
    expect(commit().status).toBe(0);
    expect(readFileSync(join(dir, "runs.log"), "utf8")).toMatch(/guard-staged pre-commit allowed staged=1/);
  });
});

describe("stripAnsi", () => {
  it("removes colour codes so the summary can be read", async () => {
    const { stripAnsi } = await import("../../scripts/hooks/hook-log");
    expect(stripAnsi("\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m30 passed\u001b[39m")).toBe("      Tests  30 passed");
  });
});
