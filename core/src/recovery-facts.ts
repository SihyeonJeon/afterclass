/**
 * "How it came back" (Req 60): the evidence for the two stages of a recovery, as rows of text.
 * Stage one is the capture that was found. Stage two is the lesson made to run again: the engine
 * and why, the rules applied, what ran it, and the replacement's size. Every row is read from a
 * module that already decides it (`fidelity.ts`, `language-rules.ts`, `fragment.ts`); this file
 * adds no data of its own. Pure: no DOM, no network, never throws.
 */

import {
  ENGINE_LABEL,
  chooseEngine,
  classifyLessonFidelity,
  defaultEngineFor,
  scanConstructs,
  scanImports,
  type EngineKind,
} from "./fidelity";
import { FRAGMENT_LENGTH_LIMIT } from "./fragment";
import { languageRulesFor } from "./language-rules";
import type { LessonFile } from "./types";

export interface FactRow {
  label: string;
  text: string;
}

export interface RecoveryFacts {
  /** Stage one: what the archive had. */
  capture: FactRow[];
  /** Stage two: what this page did with it. */
  rerun: FactRow[];
}

export interface RecoveryInput {
  /** The type from the index entry (`python`, `python3`, `html`, ...). */
  type: string;
  /** The capture date as text, already formatted. */
  captureDate: string;
  /** The 14-digit capture timestamp, for the strip's date ("24 May 2017"). */
  captureTimestamp?: string | undefined;
  /** The capture address, or undefined for the bundled demonstration. */
  captureAddress?: string | undefined;
  files: readonly LessonFile[];
  /** Length of the encoded fragment, when a replacement was built. */
  fragmentLength?: number | undefined;
  demo?: boolean;
}

const n = (v: number): string => v.toLocaleString("en-US");

/** The main file as the Runner picks it: `main.py`, else the first `.py`, else the first file. */
function mainSource(files: readonly LessonFile[]): string {
  const main = files.find((f) => f.name === "main.py") ?? files.find((f) => f.name.toLowerCase().endsWith(".py")) ?? files[0];
  return main?.content ?? "";
}

function firstSentence(text: string): string {
  const i = text.search(/\.\s/);
  return i < 0 ? text : text.slice(0, i + 1);
}

/** Why this engine, in one sentence: the deciding table entry, or the type's default. */
export function engineReason(type: string, constructs: Parameters<typeof chooseEngine>[0], engine: EngineKind): string {
  const { entries } = chooseEngine(constructs, type);
  const deciding = entries.find((e) => e.engine === engine);
  if (deciding !== undefined) return `The engine table says so: ${firstSentence(deciding.reason)}`;
  if (defaultEngineFor(type) === "fork") {
    return "Type python defaults to Trinket's own engine, and in the engine comparison it finished every fixture the stock engine finished and more. Nothing in this code needs the other engine.";
  }
  return "This type ran on a server on Trinket and no fixture of it was measured on the fork, so it stays on the stock engine.";
}

function runsOn(type: string, imports: readonly string[], runOffered: boolean): string {
  if (!runOffered) return "Not run here. The files are read and offered as files.";
  if (type === "html") return "A sandboxed frame for web pages, with no request unless each one is allowed.";
  const parts: string[] = [];
  if (imports.includes("sense_hat")) parts.push("the Runner's Sense HAT emulator (emulated values, not measurements)");
  if (imports.includes("turtle")) parts.push("a turtle canvas");
  if (imports.includes("processing")) parts.push("a Processing canvas");
  parts.push("text output");
  const text = `${parts.join(" and ")}.`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function describeRecovery(input: RecoveryInput): RecoveryFacts {
  const files = Array.isArray(input.files) ? input.files : [];
  const code = files.map((f) => (typeof f?.content === "string" ? f.content : "")).join("\n");
  const imports = scanImports(code);
  const constructs = scanConstructs(code, imports);
  const verdict = classifyLessonFidelity({ files, language: input.type }, { type: input.type });

  const fileText = files.map((f) => `${f.name} (${n(f.content.length)} characters)`).join(", ");
  const capture: FactRow[] = [
    { label: "Capture date", text: input.demo === true ? "None. The demonstration capture ships with this page." : input.captureDate },
    ...(input.captureAddress !== undefined && input.demo !== true ? [{ label: "Capture address", text: input.captureAddress }] : []),
    { label: "Files read", text: files.length === 0 ? "None." : `${files.length} ${files.length === 1 ? "file" : "files"}: ${fileText}` },
  ];

  const rerun: FactRow[] = [];
  const isPython = input.type === "python" || input.type === "python3";
  if (isPython && verdict.runOffered) {
    rerun.push({ label: "Python engine", text: `${ENGINE_LABEL[verdict.engine]}. ${engineReason(input.type, constructs, verdict.engine)}` });
    const rules = languageRulesFor(input.type, mainSource(files));
    const ruleText = /^[A-Z]/.test(rules.reason) ? rules.reason : `Python ${rules.name === "python2" ? "2" : "3"} rules, because ${rules.reason}`;
    rerun.push({ label: "Language rules", text: ruleText });
  }
  rerun.push({ label: "Ran on", text: runsOn(input.type, imports, verdict.runOffered) });
  if (input.fragmentLength !== undefined && verdict.runOffered) {
    rerun.push({
      label: "Replacement",
      text:
        input.fragmentLength <= FRAGMENT_LENGTH_LIMIT
          ? `${n(input.fragmentLength)} of ${n(FRAGMENT_LENGTH_LIMIT)} characters allowed in a link. The lesson travels inside the link.`
          : `${n(input.fragmentLength)} characters, over the ${n(FRAGMENT_LENGTH_LIMIT)} allowed in a link. The page offers a zip and a one-page download instead.`,
    });
  } else if (!verdict.runOffered) {
    rerun.push({ label: "Replacement", text: "None. A lesson that isn't run here gets no replacement link." });
  }
  return { capture, rerun };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "24 May 2017" from a 14-digit Wayback timestamp, or undefined when it isn't one (the timestamp is UTC). */
export function longCaptureDate(timestamp: string | undefined): string | undefined {
  const m = typeof timestamp === "string" ? /^(\d{4})(\d{2})(\d{2})\d{6}$/.exec(timestamp) : null;
  if (m === null) return undefined;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${day} ${MONTHS[month - 1]} ${m[1]}`;
}

/** The engine in a few words for the strip. */
const ENGINE_SHORT: Record<EngineKind, string> = { stock: "Skulpt 1.2.0", fork: "Trinket's Skulpt fork 0.11.1.34" };

/**
 * The same two stages as one line of four steps: found, read, running, replacement. Each step is
 * built from the facts of this lesson (the capture, the files, the engine and runner the page picked,
 * the encoded length). The full card (`describeRecovery`) holds the reasons. Never throws.
 */
export function describeStrip(input: RecoveryInput): FactRow[] {
  const files = Array.isArray(input.files) ? input.files : [];
  const code = files.map((f) => (typeof f?.content === "string" ? f.content : "")).join("\n");
  const imports = scanImports(code);
  const verdict = classifyLessonFidelity({ files, language: input.type }, { type: input.type });
  const date = longCaptureDate(input.captureTimestamp);
  const found =
    input.demo === true
      ? "the bundled demonstration capture, written for this project"
      : date !== undefined
        ? `capture of ${date} on the Internet Archive`
        : input.captureDate === "" || input.captureDate === "capture date unknown"
          ? "a capture on the Internet Archive, date unknown"
          : `capture of ${input.captureDate} on the Internet Archive`;
  const read = files.length === 0 ? "no files" : `${files.length} ${files.length === 1 ? "file" : "files"}`;
  let running: string;
  if (!verdict.runOffered) running = "not run here, the files are offered";
  else if (input.type === "html") running = "a sandboxed web page frame";
  else {
    const parts = [ENGINE_SHORT[verdict.engine]];
    if (imports.includes("sense_hat")) parts.push("Sense HAT emulator");
    if (imports.includes("turtle")) parts.push("turtle canvas");
    if (imports.includes("processing")) parts.push("Processing canvas");
    running = parts.join(" + ");
  }
  let replacement: string;
  if (!verdict.runOffered) replacement = "none";
  else if (input.fragmentLength === undefined) replacement = "not built yet";
  else if (input.fragmentLength <= FRAGMENT_LENGTH_LIMIT) replacement = `${n(input.fragmentLength)} characters`;
  else replacement = `${n(input.fragmentLength)} characters, over the ${n(FRAGMENT_LENGTH_LIMIT)} a link holds`;
  return [
    { label: "Found", text: found },
    { label: "Read", text: read },
    { label: "Running", text: running },
    { label: "Replacement", text: replacement },
  ];
}
