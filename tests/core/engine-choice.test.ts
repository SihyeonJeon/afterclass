import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ENGINE_CHOICE, chooseEngine, scanConstructs, type EngineKind } from "../../core/src/fidelity";
import type { EngineTableRow } from "../../core/src/engine-report";
import { RUNTIME_FIXTURES } from "../fixtures/runtime/index";

const table = JSON.parse(readFileSync(join(__dirname, "..", "..", "docs", "engine-table.json"), "utf8")) as {
  rows: EngineTableRow[];
};
const row = (fixture: string, engine: EngineKind) =>
  table.rows.find((r) => r.fixture === fixture && r.engine === engine);

describe("EngineChoice follows the Engine_Table", () => {
  it("has a recorded row for both engines for every entry", () => {
    for (const e of ENGINE_CHOICE) {
      expect(row(e.fixture, "stock"), e.fixture).toBeDefined();
      expect(row(e.fixture, "fork"), e.fixture).toBeDefined();
    }
  });

  it("chooses the fork only where the fork finished normally and stock did not", () => {
    for (const e of ENGINE_CHOICE.filter((x) => x.engine === "fork")) {
      expect(row(e.fixture, "fork")!.result.kind).toBe("finished normally");
      expect(row(e.fixture, "stock")!.result.kind).not.toBe("finished normally");
    }
  });

  it("keeps the stock engine wherever it finished normally", () => {
    for (const e of ENGINE_CHOICE.filter((x) => x.engine === "stock" && row(x.fixture, "stock")!.result.kind === "finished normally")) {
      expect(e.engine).toBe("stock");
    }
  });

  it("every fixture construct is covered by an entry", () => {
    for (const fx of RUNTIME_FIXTURES) expect(ENGINE_CHOICE.some((e) => e.fixture === fx.name), fx.name).toBe(true);
  });

  it("the static scan picks the same engine the table supports for each fixture", () => {
    for (const fx of RUNTIME_FIXTURES) {
      const code = fx.lesson.files.map((f) => f.content).join("\n");
      const expected = ENGINE_CHOICE.find((e) => e.fixture === fx.name)!.engine;
      expect(chooseEngine(scanConstructs(code)).engine, fx.name).toBe(expected);
    }
  });

  it("scan does not flag colour fractions the stock engine accepts, and never throws", () => {
    expect(scanConstructs("t.color(1, 0, 0)")).not.toContain("turtle-color-int-form");
    expect(scanConstructs("t.color(255, 0, 0)")).toContain("turtle-color-int-form");
    expect(() => scanConstructs(undefined as unknown as string)).not.toThrow();
  });
});
