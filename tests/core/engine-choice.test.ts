import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_ENGINE_BY_TYPE,
  ENGINE_CHOICE,
  UNSCANNED_CONSTRUCTS,
  chooseEngine,
  chooseEngineByScan,
  defaultEngineFor,
  scanConstructs,
  type EngineKind,
} from "../../core/src/fidelity";
import type { EngineTableRow, ObservedResult } from "../../core/src/engine-report";
import { RUNTIME_FIXTURES } from "../fixtures/runtime/index";

interface ComparisonRow {
  fixture: string;
  stock: ObservedResult;
  fork: ObservedResult;
  oldDefault: { engine: EngineKind; result: ObservedResult };
  newDefault: { engine: EngineKind; result: ObservedResult };
}

const table = JSON.parse(readFileSync(join(__dirname, "..", "..", "docs", "engine-table.json"), "utf8")) as {
  rows: EngineTableRow[];
  defaultComparison?: ComparisonRow[];
};
const row = (fixture: string, engine: EngineKind) => table.rows.find((r) => r.fixture === fixture && r.engine === engine);
const cmp = (fixture: string) => table.defaultComparison?.find((r) => r.fixture === fixture);

describe("EngineChoice follows the recorded rows", () => {
  it("has a recorded raw row for both engines for every entry", () => {
    for (const e of ENGINE_CHOICE) {
      expect(row(e.fixture, "stock"), e.fixture).toBeDefined();
      expect(row(e.fixture, "fork"), e.fixture).toBeDefined();
    }
  });

  it("has a Runner comparison row for every fixture and no extra rows", () => {
    expect((table.defaultComparison ?? []).map((r) => r.fixture).sort()).toEqual(RUNTIME_FIXTURES.map((f) => f.name).sort());
  });

  it("an entry names an engine only where the Runner rows show only that engine finishing the fixture", () => {
    for (const e of ENGINE_CHOICE) {
      const c = cmp(e.fixture);
      expect(c, e.fixture).toBeDefined();
      const stockOk = c!.stock.kind === "finished normally";
      const forkOk = c!.fork.kind === "finished normally";
      if (e.engine === "fork") expect([forkOk, stockOk], e.fixture).toEqual([true, false]);
      else if (e.engine === "stock") expect([forkOk, stockOk], e.fixture).toEqual([false, true]);
      else expect([forkOk, stockOk], e.fixture).toEqual([true, true]);
    }
  });

  it("every fixture is covered by an entry", () => {
    for (const fx of RUNTIME_FIXTURES) expect(ENGINE_CHOICE.some((e) => e.fixture === fx.name), fx.name).toBe(true);
  });

  it("the default for python is the fork and for python3 the stock engine; nothing else is configured", () => {
    expect(DEFAULT_ENGINE_BY_TYPE).toEqual({ python: "fork", python3: "stock" });
    expect(defaultEngineFor("python")).toBe("fork");
    expect(defaultEngineFor("python3")).toBe("stock");
    expect(defaultEngineFor("html")).toBe("stock");
  });

  it("the current rule finishes at least as many fixtures as the old rule, and every fixture the stock engine finishes", () => {
    const rows = table.defaultComparison ?? [];
    const done = (r: ObservedResult) => r.kind === "finished normally";
    expect(rows.filter((r) => done(r.newDefault.result)).length).toBeGreaterThanOrEqual(rows.filter((r) => done(r.oldDefault.result)).length);
    expect(rows.filter((r) => done(r.stock)).every((r) => done(r.newDefault.result))).toBe(true);
    // The fork alone would not: it fails at least one fixture the stock engine finishes.
    expect(rows.some((r) => done(r.stock) && !done(r.fork))).toBe(true);
  });

  it("the engine the current rule picks for each fixture is the one recorded as the new default", () => {
    for (const fx of RUNTIME_FIXTURES) {
      const code = fx.lesson.files.map((f) => f.content).join("\n");
      expect(chooseEngine(scanConstructs(code), fx.lesson.language).engine, fx.name).toBe(cmp(fx.name)!.newDefault.engine);
      expect(chooseEngineByScan(scanConstructs(code)).engine, fx.name).toBe(cmp(fx.name)!.oldDefault.engine);
    }
  });

  it("forms the line scan cannot see still go to the fork for python, and are documented as unscanned", () => {
    const hidden = "import turtle\nr = 200\nc = (r, 0, 9)\nt = turtle.Turtle()\nt.color(c)\nt.color(r, r, r)\n";
    expect(scanConstructs(hidden)).not.toContain("turtle-color-variable-form");
    expect(chooseEngine(scanConstructs(hidden), "python").engine).toBe("fork");
    expect(UNSCANNED_CONSTRUCTS.slice(0, 3)).toEqual(["turtle-color-variable-form", "turtle-color-tuple-variable", "loadimage-asset"]);
  });

  it("f-strings and non-ASCII literals go to the stock engine for python, because only it printed the expected text", () => {
    expect(scanConstructs("name = 'a'\nprint(f'hi {name}')\n")).toContain("fstring-literal");
    expect(scanConstructs("print(rf'a{1}')")).toContain("fstring-literal");
    expect(scanConstructs("x = 'if'  # f'\nprint(x)")).not.toContain("fstring-literal");
    expect(scanConstructs("print('caf\u00e9 \\\\ x')")).toContain("emoji-literal");
    expect(chooseEngine(scanConstructs("print(f'a{1}')"), "python").engine).toBe("stock");
    expect(chooseEngine(scanConstructs("print('caf\u00e9')"), "python").engine).toBe("stock");
    expect(chooseEngine(scanConstructs("print('plain')"), "python").engine).toBe("fork");
  });

  it("a lesson that needs both engines gets the type default", () => {
    expect(chooseEngine(["turtle-color-int-form", "fstring-literal"], "python").engine).toBe("fork");
    expect(chooseEngine(["turtle-color-int-form", "fstring-literal"], "python3").engine).toBe("stock");
  });

  it("python3 keeps the stock engine unless a scanned construct only the fork ran is present", () => {
    expect(chooseEngine([], "python3").engine).toBe("stock");
    expect(chooseEngine(["turtle-color-int-form"], "python3").engine).toBe("fork");
    expect(chooseEngine(["turtle-handlers"], "python3").engine).toBe("stock");
  });

  it("scan does not flag colour fractions the stock engine accepts, and never throws", () => {
    expect(scanConstructs("t.color(1, 0, 0)")).not.toContain("turtle-color-int-form");
    expect(scanConstructs("t.color(255, 0, 0)")).toContain("turtle-color-int-form");
    expect(() => scanConstructs(undefined as unknown as string)).not.toThrow();
  });
});
