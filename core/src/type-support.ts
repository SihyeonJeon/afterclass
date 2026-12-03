/**
 * What the App does with each Trinket type (Req 50.1). The one table: the result rows, the README
 * table, the documents and the first-screen text take their words and sums from here. Pure.
 */
import type { TypeSegment } from "./types";

export interface TypeSupport {
  /** True when the App runs lessons of this type. */
  runs: boolean;
  /** The page that runs it, or null when the lesson is read and offered as files only. */
  runner: "python" | "html" | null;
  /** Short words for a table cell. */
  label: string;
}

export const TYPE_SUPPORT: Readonly<Record<TypeSegment, TypeSupport>> = {
  python: { runs: true, runner: "python", label: "runs on the Python runner (Skulpt)" },
  python3: { runs: true, runner: "python", label: "runs on the Python runner (Skulpt); fidelity unknown" },
  html: { runs: true, runner: "html", label: "runs on the HTML runner (sandboxed frame)" },
  glowscript: { runs: false, runner: null, label: "read and offered as files, not run here" },
  blocks: { runs: false, runner: null, label: "read and offered as files, not run here" },
  pygame: { runs: false, runner: null, label: "read and offered as files, not run here" },
  music: { runs: false, runner: null, label: "read and offered as files, not run here" },
  java: { runs: false, runner: null, label: "read and offered as files, not run here" },
  R: { runs: false, runner: null, label: "read and offered as files, not run here" },
};

/** The order types are listed in: the three that run, then the six that are files only. */
export const TYPE_ORDER: readonly TypeSegment[] = ["python", "python3", "html", "glowscript", "blocks", "pygame", "music", "java", "R"];

export function isRunType(type: string): boolean {
  return Object.prototype.hasOwnProperty.call(TYPE_SUPPORT, type) && TYPE_SUPPORT[type as TypeSegment].runs;
}

/** One sentence for a result row. Empty for a type the table doesn't know. */
export function describeTypeSupport(type: string): string {
  if (!Object.prototype.hasOwnProperty.call(TYPE_SUPPORT, type)) return "";
  const s = TYPE_SUPPORT[type as TypeSegment];
  if (s.runner === "html") return "This type runs here on the HTML runner, in a sandboxed frame that makes no network request unless each one is allowed.";
  if (s.runner === "python") return "This type runs here on the Python runner.";
  return "This type isn't run here. If its capture holds a lesson, the files are read from it and offered as text with their source.";
}

export interface TypeCounts {
  rows: { type: TypeSegment; count: number; runs: boolean; label: string }[];
  /** Captured IDs of the types that run. */
  runs: number;
  /** Captured IDs of the types that are read and offered as files only. */
  filesOnly: number;
  total: number;
}

/** Per-type rows and the two sums, from the manifest's `totalsByType`. A type the manifest lacks counts 0. */
export function typeCounts(totalsByType: Readonly<Record<string, number>>): TypeCounts {
  const rows = TYPE_ORDER.map((type) => {
    const n = totalsByType[type];
    return { type, count: typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0, runs: TYPE_SUPPORT[type].runs, label: TYPE_SUPPORT[type].label };
  });
  const runs = rows.filter((r) => r.runs).reduce((a, r) => a + r.count, 0);
  const filesOnly = rows.filter((r) => !r.runs).reduce((a, r) => a + r.count, 0);
  return { rows, runs, filesOnly, total: runs + filesOnly };
}

/** The static page that shows a lesson of this type: `html-runner.html` for `html`, `runner.html` for the rest. */
export function runnerPageFor(language: string): "runner.html" | "html-runner.html" {
  return language === "html" ? "html-runner.html" : "runner.html";
}
