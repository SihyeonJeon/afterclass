/**
 * Engine default comparison (Req 22.3). Every Fidelity_Fixture is run through the built Runner
 * once with the engine forced to stock and once forced to fork (`runner.html?engine=`). The
 * result under each default policy is the row of the engine that policy would pick, so no
 * fixture is run more often than needed. Fixture results describe the fixtures only.
 */

import type { Browser } from "@playwright/test";
import { describeResult, type ObservedResult } from "../../core/src/engine-report";
import { chooseEngineByScan, chooseEngine, scanConstructs, type EngineKind } from "../../core/src/fidelity";
import { RUNTIME_FIXTURES, type RuntimeFixture } from "../fixtures/runtime/index";
import type { RunnerServers } from "./runner-session";
import { runInRunner } from "./runner-session";

/**
 * A run counts as "finished normally" only when it printed what the fixture expects. A run that
 * ends without an error but prints something else (the fork printed non-ASCII text as
 * mis-decoded bytes) is recorded as a failure with the error type OutputMismatch.
 */
export function judgeOutput(observed: ObservedResult, output: string, expected: string): ObservedResult {
  if (observed.kind !== "finished normally" || output === expected) return observed;
  return {
    kind: "finished with a failure",
    errorType: "OutputMismatch",
    message: `printed ${JSON.stringify(output.slice(0, 60))} instead of the expected text`,
  };
}

export interface ComparisonRow {
  fixture: string;
  stock: ObservedResult;
  fork: ObservedResult;
  /** Engine the old rule (stock unless the scan names a fork-only construct) picks, and what it got. */
  oldDefault: { engine: EngineKind; result: ObservedResult };
  /** Engine the current rule picks, and what it got. */
  newDefault: { engine: EngineKind; result: ObservedResult };
}

export async function runFixtureForced(
  browser: Browser,
  servers: RunnerServers,
  fx: RuntimeFixture,
  engine: EngineKind | undefined,
): Promise<ObservedResult> {
  try {
    const r = await runInRunner(
      browser,
      servers,
      {
        files: fx.lesson.files,
        name: fx.lesson.name,
        ...(fx.lesson.assetReferences.length > 0 ? { assetNames: fx.lesson.assetNames, assetReferences: fx.lesson.assetReferences } : {}),
        ...(fx.runner?.archivedImageMode === true ? { archivedImageMode: true } : {}),
      },
      {
        timeoutMs: 20_000,
        ...(fx.inputs !== undefined ? { inputs: fx.inputs } : {}),
        ...(engine !== undefined ? { engine } : {}),
        ...(fx.runner !== undefined ? { fakeArchive: fx.runner.fakeArchive } : {}),
      },
    );
    return judgeOutput(r.observed, r.output, fx.expectedOutput);
  } catch (e) {
    return {
      kind: "finished with a failure",
      errorType: "HarnessError",
      message: e instanceof Error ? (e.message.split("\n")[0] ?? "").slice(0, 200) : String(e).slice(0, 200),
    };
  }
}

export async function measureDefaultComparison(browser: Browser, servers: RunnerServers): Promise<ComparisonRow[]> {
  const rows: ComparisonRow[] = [];
  for (const fx of RUNTIME_FIXTURES) {
    const stock = await runFixtureForced(browser, servers, fx, "stock");
    const fork = await runFixtureForced(browser, servers, fx, "fork");
    const constructs = scanConstructs(fx.lesson.files.map((f) => f.content).join("\n"));
    const oldEngine = chooseEngineByScan(constructs).engine;
    const newEngine = chooseEngine(constructs, fx.lesson.language).engine;
    rows.push({
      fixture: fx.name,
      stock,
      fork,
      oldDefault: { engine: oldEngine, result: oldEngine === "stock" ? stock : fork },
      newDefault: { engine: newEngine, result: newEngine === "stock" ? stock : fork },
    });
  }
  return rows;
}

export function countFinished(rows: readonly ComparisonRow[], pick: (r: ComparisonRow) => ObservedResult): number {
  return rows.filter((r) => pick(r).kind === "finished normally").length;
}

export function renderComparisonMarkdown(rows: readonly ComparisonRow[]): string {
  const lines = [
    "| Fixture | Forced stock | Forced fork | Old default (stock + scan) picks, result | New default picks, result |",
    "| --- | --- | --- | --- | --- |",
  ];
  const cell = (r: ObservedResult): string => describeResult(r).replace(/\|/g, "/");
  for (const r of rows) {
    lines.push(
      `| ${r.fixture} | ${cell(r.stock)} | ${cell(r.fork)} | ${r.oldDefault.engine}: ${cell(r.oldDefault.result)} | ${r.newDefault.engine}: ${cell(r.newDefault.result)} |`,
    );
  }
  const n = rows.length;
  lines.push(
    "",
    `Finished normally out of ${n}: forced stock ${countFinished(rows, (r) => r.stock)}, forced fork ${countFinished(rows, (r) => r.fork)}, old default ${countFinished(rows, (r) => r.oldDefault.result)}, new default ${countFinished(rows, (r) => r.newDefault.result)}.`,
  );
  return lines.join("\n");
}
