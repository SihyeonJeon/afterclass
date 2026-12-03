import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classifyLessonFidelity, type FidelityClass } from "../../core/src/fidelity";
import type { EngineTableRow } from "../../core/src/engine-report";
import { RUNTIME_FIXTURES } from "../fixtures/runtime/index";

/**
 * Req 20.7 to 20.9. Compares the class the classifier predicts for each Fidelity_Fixture
 * with the result recorded by `npm run verify:runtime` for the same fixture run through the
 * built Runner (docs/engine-table.json, `runnerRows`). A fixture with no recorded result fails.
 * Fixture results describe the fixtures only.
 */
const table = JSON.parse(readFileSync(join(__dirname, "..", "..", "docs", "engine-table.json"), "utf8")) as {
  runnerRows?: (EngineTableRow & { predictedClass?: string })[];
};

function agrees(predicted: FidelityClass, observed: EngineTableRow["result"]["kind"]): boolean {
  if (predicted === "runs here" || predicted === "runs with notes") return observed === "finished normally";
  return observed === "finished with a failure";
}

describe("predicted fidelity class agrees with the browser result for every Fidelity_Fixture", () => {
  for (const fx of RUNTIME_FIXTURES) {
    it(fx.name, () => {
      const row = table.runnerRows?.find((r) => r.fixture === fx.name);
      expect(row, `no recorded result for ${fx.name}; run npm run verify:runtime`).toBeDefined();
      const v = classifyLessonFidelity({
        files: fx.lesson.files,
        language: fx.lesson.language,
        assetNames: fx.lesson.assetNames,
        assetReferences: fx.lesson.assetReferences,
      });
      expect(
        agrees(v.fidelityClass, row!.result.kind),
        `${fx.name}: predicted "${v.fidelityClass}" but the browser result is "${row!.result.kind}"`,
      ).toBe(true);
      // The class recorded by the verify script is the one the classifier gives now.
      expect(row!.predictedClass).toBe(v.fidelityClass);
      expect(row!.engine).toBe(v.engine);
    });
  }

  it("has a recorded result for every fixture and no extra rows", () => {
    const names = RUNTIME_FIXTURES.map((f) => f.name).sort();
    expect((table.runnerRows ?? []).map((r) => r.fixture).sort()).toEqual(names);
  });

  it("the agreement rule: runs and runs with notes agree only with finished normally", () => {
    expect(agrees("runs here", "finished normally")).toBe(true);
    expect(agrees("runs with notes", "finished normally")).toBe(true);
    expect(agrees("runs here", "finished with a failure")).toBe(false);
    expect(agrees("runs with notes", "did not finish")).toBe(false);
    expect(agrees("cannot run here", "finished with a failure")).toBe(true);
    expect(agrees("cannot run here", "finished normally")).toBe(false);
    expect(agrees("cannot run here", "did not finish")).toBe(false);
  });
});
