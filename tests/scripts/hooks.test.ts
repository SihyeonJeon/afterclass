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
