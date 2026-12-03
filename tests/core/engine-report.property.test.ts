import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  buildVerifyReport,
  renderEngineTableMarkdown,
  type ObservedResult,
  type VerifyOutcome,
} from "../../core/src/engine-report";

const resultArb: fc.Arbitrary<ObservedResult> = fc.oneof(
  fc.constant<ObservedResult>({ kind: "finished normally" }),
  fc.constant<ObservedResult>({ kind: "did not finish" }),
  fc
    .record({ errorType: fc.string(), message: fc.string({ unit: "binary" }) })
    .map((r): ObservedResult => ({ kind: "finished with a failure", ...r })),
);

const outcomeArb: fc.Arbitrary<VerifyOutcome> = fc.record(
  {
    fixture: fc.string({ minLength: 1 }),
    engine: fc.constantFrom("stock" as const, "fork" as const),
    engineVersion: fc.string(),
    result: resultArb,
    runDate: fc.constant("2026-12-03"),
    notRunReason: fc.string(),
  },
  { requiredKeys: ["fixture", "engine", "engineVersion", "runDate"] },
);

describe("Property 25: verification report counts always sum to the total", () => {
  it("the three counts sum to the number of fixtures run, and not-run pairs are listed", () => {
    fc.assert(
      fc.property(fc.array(outcomeArb, { maxLength: 30 }), (outcomes) => {
        const report = buildVerifyReport(outcomes);
        const sum =
          report.counts["finished normally"] +
          report.counts["finished with a failure"] +
          report.counts["did not finish"];
        expect(sum).toBe(report.fixturesRun);
        expect(report.rows.length).toBe(report.fixturesRun);
        expect(report.fixturesRun + report.notRun.length).toBe(outcomes.length);
      }),
    );
  });

  it("renders one table row per report row without throwing", () => {
    fc.assert(
      fc.property(fc.array(outcomeArb, { maxLength: 10 }), (outcomes) => {
        const report = buildVerifyReport(outcomes);
        const md = renderEngineTableMarkdown(report.rows);
        expect(md.split("\n").filter((l) => l.startsWith("| ")).length).toBe(report.rows.length + 2);
      }),
    );
  });
});
