import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildVerifyReport,
  describeResult,
  renderEngineTableMarkdown,
  renderVerifyReportText,
  type VerifyOutcome,
} from "../../core/src/engine-report";
import { RUNTIME_FIXTURES } from "../fixtures/runtime/index";

const day = "2026-12-03";

describe("verify report", () => {
  const outcomes: VerifyOutcome[] = [
    { fixture: "a", engine: "stock", engineVersion: "v1", result: { kind: "finished normally" }, runDate: day, predictedClass: "runs here" },
    {
      fixture: "b",
      engine: "stock",
      engineVersion: "v1",
      result: { kind: "finished with a failure", errorType: "ValueError", message: "bad color sequence" },
      runDate: day,
      predictedClass: "cannot run here",
    },
    // A fixture that failed to run does not stop the ones after it.
    { fixture: "c", engine: "fork", engineVersion: "v2", result: { kind: "did not finish" }, runDate: day },
    { fixture: "d", engine: "fork", engineVersion: "v2", runDate: day, notRunReason: "capture could not be extracted" },
  ];
  const report = buildVerifyReport(outcomes);

  it("lists every failure with its error type and message, and continues after it", () => {
    const text = renderVerifyReportText(report);
    expect(text).toContain("b / stock v1: finished with a failure: ValueError: bad color sequence");
    expect(text).toContain("c / fork v2: did not finish");
    expect(text).toContain("[predicted: cannot run here]");
    expect(report.rows.map((r) => r.fixture)).toEqual(["a", "b", "c"]);
  });

  it("counts the three results so they sum to the fixtures run, and lists the one not run", () => {
    expect(report.counts).toEqual({ "finished normally": 1, "finished with a failure": 1, "did not finish": 1 });
    expect(report.fixturesRun).toBe(3);
    expect(report.notRun).toEqual([{ fixture: "d", engine: "fork", reason: "capture could not be extracted" }]);
    expect(renderVerifyReportText(report)).toContain("not run: d/fork (capture could not be extracted)");
  });

  it("renders the table with the error type and message", () => {
    const md = renderEngineTableMarkdown(report.rows);
    expect(md).toContain("| b | stock | v1 | finished with a failure: ValueError: bad color sequence | 2026-12-03 |");
    expect(describeResult({ kind: "did not finish" })).toBe("did not finish");
  });
});

describe("report and docs contain no real lesson text", () => {
  const root = join(__dirname, "..", "..");
  const files = ["docs/runtime-fidelity.md", "docs/engine-table.json"].map((f) => [f, readFileSync(join(root, f), "utf8")] as const);

  it.each(files)("%s has no trinketObject text", (_name, text) => {
    expect(text).not.toMatch(/trinketObject/);
  });

  it("every fixture named in the table is one of the original fixtures", () => {
    const table = JSON.parse(files[1]![1]) as { rows: { fixture: string }[]; runnerRows: { fixture: string }[] };
    const known = new Set(RUNTIME_FIXTURES.map((f) => f.name));
    for (const r of [...table.rows, ...table.runnerRows]) expect(known.has(r.fixture), r.fixture).toBe(true);
  });

  it("no source line of a fixture lesson is copied into the docs or the table", () => {
    // The fixtures are original, so this guards the opposite risk too: lesson code leaking into reports.
    for (const [, text] of files) {
      for (const fx of RUNTIME_FIXTURES) {
        for (const f of fx.lesson.files) {
          for (const line of f.content.split("\n").map((l) => l.trim()).filter((l) => l.length > 24)) {
            expect(text.includes(line), `${fx.name}: ${line}`).toBe(false);
          }
        }
      }
    }
  });
});
