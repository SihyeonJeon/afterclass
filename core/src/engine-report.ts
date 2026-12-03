/**
 * Engine measurement report types and rendering (Req 16.3, 21.2, 21.3, 21.5).
 * Pure: no DOM, no network, no Node-only APIs.
 *
 * The rows come from running each Fidelity_Fixture once per engine in a real browser
 * (tests/e2e/verify-app.ts --runtime). They describe the fixtures only.
 */

export type EngineName = "stock" | "fork";

export const ENGINE_NAMES: readonly EngineName[] = ["stock", "fork"];

export type ObservedResult =
  | { kind: "finished normally" }
  | { kind: "finished with a failure"; errorType: string; message: string }
  | { kind: "did not finish" };

export type ObservedKind = ObservedResult["kind"];

export interface EngineTableRow {
  fixture: string;
  engine: EngineName;
  engineVersion: string;
  result: ObservedResult;
  /** ISO date (YYYY-MM-DD) of the run. */
  runDate: string;
}

/**
 * What the Engine_Table records about each engine, as plain lists of construct ids and
 * module names. The classifier reads these; they are filled in from measured rows.
 */
export interface EngineTableFacts {
  /** Module names the engine fails to import (the import raises). */
  rejectedModules: Record<EngineName, string[]>;
  /** Construct ids the engine rejects (the program fails or does not finish). */
  rejectedConstructs: Record<EngineName, string[]>;
  /** Construct ids that run but behave differently from what the lesson means. */
  differingConstructs: Record<EngineName, string[]>;
}

export interface VerifyOutcome {
  fixture: string;
  engine: EngineName;
  engineVersion: string;
  /** Absent when the fixture could not be run at all (for example, its capture was unreadable). */
  result?: ObservedResult;
  runDate: string;
  /** Predicted Fidelity_Class, added by the verification script (task 27). */
  predictedClass?: string;
  /** Why the fixture was not run. */
  notRunReason?: string;
}

export interface VerifyReport {
  rows: (EngineTableRow & { predictedClass?: string })[];
  counts: { "finished normally": number; "finished with a failure": number; "did not finish": number };
  /** Fixture/engine pairs that were not run, with the reason. */
  notRun: { fixture: string; engine: EngineName; reason: string }[];
  /** Number of rows (fixtures run, counted per fixture/engine pair). */
  fixturesRun: number;
}

/**
 * Group outcomes into rows, the three counts and the not-run list.
 * The three counts always sum to `fixturesRun`. Never throws.
 */
export function buildVerifyReport(outcomes: readonly VerifyOutcome[]): VerifyReport {
  const rows: VerifyReport["rows"] = [];
  const notRun: VerifyReport["notRun"] = [];
  const counts: VerifyReport["counts"] = {
    "finished normally": 0,
    "finished with a failure": 0,
    "did not finish": 0,
  };
  for (const o of outcomes) {
    if (o.result === undefined) {
      notRun.push({ fixture: o.fixture, engine: o.engine, reason: o.notRunReason ?? "not run" });
      continue;
    }
    counts[o.result.kind] += 1;
    const row: VerifyReport["rows"][number] = {
      fixture: o.fixture,
      engine: o.engine,
      engineVersion: o.engineVersion,
      result: o.result,
      runDate: o.runDate,
    };
    if (o.predictedClass !== undefined) row.predictedClass = o.predictedClass;
    rows.push(row);
  }
  return { rows, counts, notRun, fixturesRun: rows.length };
}

/** One-line text for a result, with the error type and message for a failure. */
export function describeResult(r: ObservedResult): string {
  if (r.kind === "finished with a failure") return `finished with a failure: ${r.errorType}: ${r.message}`;
  return r.kind;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** Markdown table of the rows: fixture, engine, version, observed result, run date. */
export function renderEngineTableMarkdown(rows: readonly EngineTableRow[]): string {
  const lines = [
    "| Fixture | Engine | Engine version | Observed result | Run date |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const r of rows) {
    lines.push(
      `| ${cell(r.fixture)} | ${r.engine} | ${cell(r.engineVersion)} | ${cell(describeResult(r.result))} | ${cell(r.runDate)} |`,
    );
  }
  return lines.join("\n") + "\n";
}

/** Plain-text report printed by the verification script. */
export function renderVerifyReportText(report: VerifyReport): string {
  const out: string[] = [];
  for (const r of report.rows) {
    const cls = r.predictedClass !== undefined ? `  [predicted: ${r.predictedClass}]` : "";
    out.push(`${r.fixture} / ${r.engine} ${r.engineVersion}: ${describeResult(r.result)}${cls}`);
  }
  out.push("");
  out.push(
    `fixtures run: ${report.fixturesRun}; finished normally: ${report.counts["finished normally"]}; ` +
      `finished with a failure: ${report.counts["finished with a failure"]}; did not finish: ${report.counts["did not finish"]}`,
  );
  out.push(
    report.notRun.length === 0
      ? "not run: none"
      : "not run: " + report.notRun.map((n) => `${n.fixture}/${n.engine} (${n.reason})`).join(", "),
  );
  return out.join("\n") + "\n";
}
