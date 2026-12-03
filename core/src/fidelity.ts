import type { TypeSegment } from "./types";
import { scanHtmlLesson } from "./html-lesson";

/**
 * Per-lesson fidelity classification (Req 6). Pure; no DOM, no network.
 * Copy here must never say "recovered", "revived" or "restored" and must never
 * claim that output matches the original Trinket output (Req 6.7, 6.8).
 */

export interface FidelityNote {
  /** Text shown to the visitor for this lesson. */
  text: string;
  /** Whether the Run control is offered. False means read-only files. */
  runOffered: boolean;
  kind: "python" | "python3" | "html" | "unsupported";
}

export const FIDELITY_TEXT_PYTHON =
  "This type ran in the browser on Skulpt originally; fidelity for this lesson isn't verified until it is run.";
export const FIDELITY_TEXT_PYTHON3 =
  "This type originally ran on a server; its fidelity in this browser runtime is unknown.";
export const FIDELITY_TEXT_UNSUPPORTED =
  "This type isn't run here. The lesson was read from the capture, and its files are shown as read-only text.";
export const FIDELITY_TEXT_HTML =
  "This type ran as a web page on Trinket. Here the page is shown in a sandboxed frame that makes no network request unless each one is allowed, so a page that needs the network shows less than it did.";

export function classifyFidelity(type: TypeSegment | "unrecognized" | "unspecified" | string): FidelityNote {
  if (type === "python") {
    return { text: FIDELITY_TEXT_PYTHON, runOffered: true, kind: "python" };
  }
  if (type === "python3") {
    return { text: FIDELITY_TEXT_PYTHON3, runOffered: true, kind: "python3" };
  }
  if (type === "html") {
    return { text: FIDELITY_TEXT_HTML, runOffered: true, kind: "html" };
  }
  return { text: FIDELITY_TEXT_UNSUPPORTED, runOffered: false, kind: "unsupported" };
}

/**
 * Top-level modules that neither engine provides. Each name was probed on 2026-12-03 with
 * `import <name>` in the measurement harness under both engines, and the import raised under
 * both (docs/runtime-fidelity.md). The list is a set of commonly imported modules, not an
 * inventory of either standard library: a module absent from this list may still fail at
 * run time, and the Runner then reports the import error.
 */
export const SKULPT_MISSING_MODULES: readonly string[] = [
  "numpy", "scipy", "pandas", "matplotlib", "sklearn", "PIL", "cv2",
  "requests", "urllib3", "bs4", "flask", "django",
  "pygame", "tkinter", "Tkinter", "pyglet", "kivy",
  "sqlite3", "socket", "threading", "multiprocessing", "subprocess",
  "asyncio", "ctypes", "sched", "select",
  "pathlib", "shutil", "tempfile", "dataclasses",
  "http", "smtplib", "email", "zipfile", "gzip", "uuid", "secrets",
  "sympy", "seaborn", "plotly", "tensorflow", "torch",
  "json", "os", "functools", "heapq", "typing", "enum", "abc",
  "statistics", "decimal", "fractions",
];

const MISSING_SET: ReadonlySet<string> = new Set(SKULPT_MISSING_MODULES);

/**
 * Best-effort scan for imported top-level module names. Line-based; ignores
 * comments, handles `import a, b as c`, `from a.b import c`. Does not parse
 * strings or multi-line constructs. Never throws. Result is deduplicated, in
 * first-seen order.
 */
export function scanImports(code: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (name: string): void => {
    const top = name.split(".")[0];
    if (top && !seen.has(top)) {
      seen.add(top);
      found.push(top);
    }
  };
  if (typeof code !== "string") return found;
  for (const rawLine of code.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "");
    let m = /^\s*from\s+([A-Za-z_][\w]*(?:\.[A-Za-z_]\w*)*)\s+import\b/.exec(line);
    if (m) {
      add(m[1] ?? "");
      continue;
    }
    m = /^\s*import\s+(.+)$/.exec(line);
    if (m) {
      for (const part of (m[1] ?? "").split(",")) {
        const nm = /^\s*([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?:\s+as\s+[A-Za-z_]\w*)?\s*;?\s*$/.exec(part);
        if (nm) add(nm[1] ?? "");
      }
    }
  }
  return found;
}

/** Returns the given modules that Skulpt 1.2.0 is not known to provide. */
export function missingSkulptModules(modules: readonly string[]): string[] {
  const out: string[] = [];
  for (const m of modules) {
    const top = m.split(".")[0];
    if (top !== undefined && MISSING_SET.has(top) && !out.includes(top)) out.push(top);
  }
  return out;
}

/** Fidelity note addendum naming missing modules (Req 6.5). Empty if none. */
export function missingModulesNote(missing: readonly string[]): string {
  if (missing.length === 0) return "";
  const base = `Skulpt 1.2.0 doesn't provide: ${missing.join(", ")}. This lesson imports them, so it may fail to run here.`;
  return base;
}

/**
 * Added when a lesson imports `sense_hat`. Trinket ran those lessons on its own Sense HAT
 * emulator. This Runner has its own small emulator with fixed, labelled emulated values.
 */
export const SENSE_HAT_NOTE =
  "sense_hat runs on this Runner's own emulator. LED colours and sensor readings are emulated values, not measurements, and only the listed calls are supported.";

/**
 * Note about Trinket-hosted assets (images etc.). Their URLs pointed at Trinket's own
 * storage, which is offline; they are never fetched. Empty if there are none.
 * (This is the one place the word "recovered" appears, and it is a negative statement.)
 */
export function assetsNote(assetNames: readonly string[]): string {
  const n = assetNames.length;
  if (n === 0) return "";
  const named = assetNames.filter((a) => a !== "");
  const list = named.length > 0 ? ` Names: ${named.join(", ")}.` : "";
  return n === 1
    ? `1 asset was hosted by Trinket and isn't recovered.${list}`
    : `${n} assets were hosted by Trinket and aren't recovered.${list}`;
}

/**
 * Lesson files (other than main.py) that import `main` while main.py imports them (Req 23.4).
 * Names are file names without `.py`, in file order. Best effort, from the same line scan as
 * `scanImports`. Never throws.
 */
export function scanCircularImports(files: readonly { name: string; content: string }[]): string[] {
  try {
    const main = files.find((f) => f.name === "main.py");
    if (main === undefined) return [];
    const mainImports = new Set(scanImports(main.content));
    const out: string[] = [];
    for (const f of files) {
      if (f === main || !f.name.endsWith(".py") || f.name.includes("/")) continue;
      const module = f.name.slice(0, -3);
      if (mainImports.has(module) && scanImports(f.content).includes("main")) out.push(module);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Note for a lesson with a circular import through `main`. It does not say the lesson fails: in
 * standard Python the second import of main.py (as `main`) can succeed or fail depending on which
 * names each file uses before the other defines them. It says that nothing shows the lesson ever
 * ran as written, because that is what the check cannot know.
 */
export function circularImportNote(modules: readonly string[]): string {
  const named = modules.map((m) => `${m}.py`).join(", ");
  return `A module imports main (${named}), and main.py imports that module. This circular import also fails in standard Python when either file uses a name before the other has defined it; standard Python resolves it by running main.py a second time under the name main. Nothing shows this lesson ever ran as written, so a failure here may be the lesson's own.`;
}

/** Text shown after a run ends in an import error (Req 6.6). */
export function importErrorNote(moduleName: string): string {
  return `The import of "${moduleName}" failed in the browser runtime. This comes from the browser runtime and not necessarily from the original lesson.`;
}

/* ------------------------------------------------------------------------- *
 * Engine choice (Req 16.4, 16.5, 16.8). Built from the Engine_Table in
 * docs/engine-table.json (written by `npm run verify:runtime`) and explained in
 * docs/runtime-fidelity.md. tests/core/engine-choice.test.ts checks that every
 * entry below still matches the recorded rows.
 * ------------------------------------------------------------------------- */

export type EngineKind = "stock" | "fork";

/** Constructs found by the static scan whose behaviour differs between the engines. */
export type ConstructId =
  | "turtle-color-int-form"
  | "addshape-image"
  | "processing-module"
  | "turtle-handlers"
  | "emoji-literal"
  | "fstring-literal"
  | "sense-hat-module"
  /** Colour given as integers or a tuple through variables, often in a sibling module. Not found by the line scan. */
  | "turtle-color-variable-form"
  | "turtle-color-tuple-variable"
  /** `loadImage` of a name in the lesson's asset list. Not found by the line scan. */
  | "loadimage-asset"
  /** Language rules (core/src/language-rules.ts): both engines follow them, so they never decide the engine. */
  | "print-statement"
  | "raw-input"
  | "integer-division"
  | "hashbang-python2"
  | "hashbang-python3"
  | "version-comment-python2";

/**
 * Constructs the line scan cannot see. Their entries document a measurement; the choice for a
 * lesson that uses them comes from the type default, which is why the default is the fork.
 */
export const UNSCANNED_CONSTRUCTS: readonly ConstructId[] = [
  "turtle-color-variable-form",
  "turtle-color-tuple-variable",
  "loadimage-asset",
  "print-statement",
  "raw-input",
  "integer-division",
  "hashbang-python2",
  "hashbang-python3",
  "version-comment-python2",
];

export interface EngineChoiceEntry {
  construct: ConstructId;
  /** The Fidelity_Fixture whose Engine_Table rows support the choice. */
  fixture: string;
  /**
   * What the rows show: `fork` when only the fork finished the fixture, `stock` when only the
   * stock engine did, `either` when both did (then the default for the lesson type decides).
   */
  engine: EngineKind | "either";
  /** Why this engine; cites the rows by fixture and engine. */
  reason: string;
}

/** The engine used for the unmeasured type `python3`, and the fallback for any other type. */
export const DEFAULT_ENGINE: EngineKind = "stock";

/**
 * Default engine per lesson type (Req 22). `python` lessons were written for Trinket's own
 * engine, and in the Runner comparison (docs/runtime-fidelity.md, "Engine default comparison")
 * the fork finished every fixture the stock engine finished and more. `python3` lessons ran on a
 * server and no `python3` fixture was measured, so they stay on the stock engine.
 */
export const DEFAULT_ENGINE_BY_TYPE: Readonly<Record<string, EngineKind>> = {
  python: "fork",
  python3: "stock",
};

export function defaultEngineFor(type: string): EngineKind {
  return DEFAULT_ENGINE_BY_TYPE[type] ?? DEFAULT_ENGINE;
}

export const ENGINE_CHOICE: readonly EngineChoiceEntry[] = [
  {
    construct: "turtle-color-int-form",
    fixture: "turtle-color-form",
    engine: "fork",
    reason: "turtle-color-form: stock failed (ValueError: bad color sequence), fork finished normally.",
  },
  {
    construct: "addshape-image",
    fixture: "addshape-image",
    engine: "fork",
    reason: "addshape-image: stock failed (TypeError, addshape() argument count), fork finished normally.",
  },
  {
    construct: "processing-module",
    fixture: "processing-sketch",
    engine: "fork",
    reason: "processing-sketch: stock failed (ExternalError), fork finished normally.",
  },
  {
    construct: "turtle-handlers",
    fixture: "turtle-handlers",
    engine: "either",
    reason: "turtle-handlers: both engines finished normally, so the default for the lesson type decides.",
  },
  {
    construct: "emoji-literal",
    fixture: "emoji-print",
    engine: "stock",
    reason:
      "emoji-print: both engines finished, but only the stock engine printed the expected text. In a string literal that has both non-ASCII characters and a backslash escape the fork printed mis-decoded bytes (café as cafÃ©); without the escape it printed them correctly. The scan flags every non-ASCII literal, which is wider than that measurement. Under a Python 2 flag the fork failed outright (SyntaxError).",
  },
  {
    construct: "fstring-literal",
    fixture: "fstring-print",
    engine: "stock",
    reason: "fstring-print: stock printed the expected text; the fork stopped with SyntaxError: bad input.",
  },
  {
    construct: "turtle-color-variable-form",
    fixture: "turtle-color-variables",
    engine: "fork",
    reason:
      "turtle-color-variables (integers through variables, in a sibling module): stock failed (ValueError: bad color sequence), fork finished. The line scan cannot see this form, so for type python the fork is the default.",
  },
  {
    construct: "turtle-color-tuple-variable",
    fixture: "turtle-color-tuple-variable",
    engine: "fork",
    reason:
      "turtle-color-tuple-variable (a tuple variable passed to color): stock failed (ValueError: bad color sequence), fork finished. The line scan cannot see this form either.",
  },
  {
    construct: "loadimage-asset",
    fixture: "processing-loadimage",
    engine: "fork",
    reason:
      "processing-loadimage: stock cannot run the processing module (ExternalError); the fork ran it and loaded the archived image once archived image mode was on.",
  },
  {
    construct: "sense-hat-module",
    fixture: "sensehat-basic",
    engine: "either",
    reason:
      "sensehat-basic: neither engine's own sense_hat ran in the Runner's configuration (stock ImportError, fork ExternalError); the Runner's emulator is registered with either engine and the Runner row finished normally under both.",
  },
  {
    construct: "print-statement",
    fixture: "print-statement",
    engine: "either",
    reason: "print-statement: both engines finished it under the language rules the Runner applies (a print statement with a format operator and one with two items), so the default for the lesson type decides.",
  },
  {
    construct: "raw-input",
    fixture: "raw-input",
    engine: "either",
    reason: "raw-input: both engines finished it under the language rules the Runner applies (raw_input() into a variable), so the default for the lesson type decides.",
  },
  {
    construct: "integer-division",
    fixture: "integer-division",
    engine: "either",
    reason: "integer-division: both engines finished it under the language rules the Runner applies (/ and // between integers under the default rules), so the default for the lesson type decides.",
  },
  {
    construct: "hashbang-python2",
    fixture: "hashbang-python2",
    engine: "either",
    reason: "hashbang-python2: both engines finished it under the language rules the Runner applies (a #!/usr/bin/python2 first line), so the default for the lesson type decides.",
  },
  {
    construct: "hashbang-python3",
    fixture: "hashbang-python3",
    engine: "either",
    reason: "hashbang-python3: both engines finished it under the language rules the Runner applies (a #!/usr/bin/env python3 first line), so the default for the lesson type decides.",
  },
  {
    construct: "version-comment-python2",
    fixture: "version-comment-python2",
    engine: "either",
    reason: "version-comment-python2: both engines finished it under the language rules the Runner applies (a `# python 2` first line), so the default for the lesson type decides.",
  },
];

/** Constructs only the fork ran. */
export const FORK_ONLY_CONSTRUCTS: readonly ConstructId[] = ENGINE_CHOICE.filter((e) => e.engine === "fork").map(
  (e) => e.construct,
);

const INT_TRIPLE_ARG = /\.\s*(?:color|pencolor|fillcolor)\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*[,)]/g;
const TUPLE_ARG = /\.\s*(?:color|pencolor|fillcolor)\s*\(\s*\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)/;
// Any addshape call: a side measurement (docs/runtime-fidelity.md) found the stock engine rejects both the one- and the two-argument form.
const ADDSHAPE_TWO_ARGS = /\.\s*addshape\s*\(/;
// An f-string prefix (f, F, rf, fr and capitals) directly before a quote. Over-matching only sends a lesson to the stock engine.
const FSTRING_PREFIX = /(?<![\w.])(?:[fF][rR]?|[rR][fF])["']/;
const ONCLICK_OR_ONKEY = /\.\s*(?:onclick|onkey|onkeypress|onkeyrelease)\s*\(/;

function nonAsciiStringLiteral(code: string): boolean {
  for (const line of code.split(/\r\n|\r|\n/)) {
    const noComment = line.replace(/#.*$/, "");
    if (/["'][^"'\n]*[^\x00-\x7f][^"'\n]*["']/.test(noComment)) return true;
  }
  return false;
}

/**
 * Best-effort static scan for the constructs in ENGINE_CHOICE. Line-based and
 * conservative. A construct it misses is not covered by the engine choice. Never throws.
 */
export function scanConstructs(code: string, imports: readonly string[] = scanImports(code)): ConstructId[] {
  const found: ConstructId[] = [];
  if (typeof code !== "string") return found;
  try {
    let colour = TUPLE_ARG.test(code);
    if (!colour) {
      INT_TRIPLE_ARG.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = INT_TRIPLE_ARG.exec(code)) !== null) {
        // Three integers all in 0..1 are accepted by the stock engine as colour fractions.
        if (Number(m[1]) > 1 || Number(m[2]) > 1 || Number(m[3]) > 1) {
          colour = true;
          break;
        }
      }
    }
    if (colour) found.push("turtle-color-int-form");
    if (ADDSHAPE_TWO_ARGS.test(code)) found.push("addshape-image");
    if (imports.includes("processing")) found.push("processing-module");
    if (ONCLICK_OR_ONKEY.test(code)) found.push("turtle-handlers");
    if (nonAsciiStringLiteral(code)) found.push("emoji-literal");
    if (code.split(/\r\n|\r|\n/).some((l) => FSTRING_PREFIX.test(l.replace(/#.*$/, "")))) found.push("fstring-literal");
    if (imports.includes("sense_hat")) found.push("sense-hat-module");
  } catch {
    // fall through with what was found
  }
  return found;
}

/**
 * The old rule, kept only so the comparison in docs/runtime-fidelity.md can run it: the stock
 * engine unless the line scan names a construct only the fork ran.
 */
export function chooseEngineByScan(constructs: readonly ConstructId[]): { engine: EngineKind; entries: EngineChoiceEntry[] } {
  const entries = ENGINE_CHOICE.filter((e) => constructs.includes(e.construct));
  const engine: EngineKind = entries.some((e) => e.engine === "fork") ? "fork" : DEFAULT_ENGINE;
  return { engine, entries };
}

/**
 * Engine for a lesson of `type` with the given constructs (Req 22). The type's default engine is
 * used unless a construct entry shows only the other engine produced the expected result. For
 * `python` that is the fork, except for constructs the rows show only the stock engine handles
 * (f-strings, and non-ASCII string literals). Pure.
 */
export function chooseEngine(
  constructs: readonly ConstructId[],
  type: string = "python",
): { engine: EngineKind; entries: EngineChoiceEntry[] } {
  const entries = ENGINE_CHOICE.filter((e) => constructs.includes(e.construct));
  const fallback = defaultEngineFor(type);
  const needsFork = entries.some((e) => e.engine === "fork");
  const needsStock = entries.some((e) => e.engine === "stock");
  // One engine is required only when the other is not also required. A lesson that needs both
  // (for example integer turtle colours and an f-string) gets the type default; neither engine
  // ran that combination, and nothing here measured it.
  const engine: EngineKind = needsFork && !needsStock ? "fork" : needsStock && !needsFork ? "stock" : fallback;
  return { engine, entries };
}

/** Engine name and version shown in the Fidelity_Note (Req 16.8). */
export const ENGINE_LABEL: Record<EngineKind, string> = {
  stock: "Skulpt 1.2.0",
  fork: "Trinket's Skulpt fork 0.11.1.34 (skulpt-dist)",
};

/* ------------------------------------------------------------------------- *
 * Asset availability (Req 19.2, 19.3)
 * ------------------------------------------------------------------------- */

export type AssetAvailability = "archived copy available" | "no archived copy found" | "availability unknown";

/**
 * What the already-loaded Capture_Index records about asset URLs. The index built today
 * records trinket embed captures only, so no deployed index carries this data and every
 * asset reads "availability unknown" until an index with asset records exists.
 */
export interface AssetIndexData {
  /** Asset URLs with a recorded Internet Archive image capture. */
  archived: ReadonlySet<string>;
  /** Asset URLs recorded as having no capture. */
  noCapture: ReadonlySet<string>;
}

/**
 * Availability of an archived copy for one asset URL, from index data already in memory.
 * There is no network-capable code path here: it never requests an asset or a Wayback URL.
 */
export function assetAvailability(assetUrl: string, index: AssetIndexData | null): AssetAvailability {
  if (index === null || typeof assetUrl !== "string") return "availability unknown";
  if (index.archived.has(assetUrl)) return "archived copy available";
  if (index.noCapture.has(assetUrl)) return "no archived copy found";
  return "availability unknown";
}

/* ------------------------------------------------------------------------- *
 * Per-lesson fidelity class (Req 20)
 * ------------------------------------------------------------------------- */

import type { AssetReference, LessonFile } from "./types";
import type { EngineTableFacts } from "./engine-report";

export type FidelityClass = "runs here" | "runs with notes" | "cannot run here";

/** The parts of a lesson the classifier reads. Both a Lesson and a decoded fragment payload fit. */
export interface ClassifiableLesson {
  files: readonly LessonFile[];
  language?: string;
  assetNames?: readonly string[];
  assetReferences?: readonly AssetReference[];
}

export interface LessonFidelity {
  fidelityClass: FidelityClass;
  /** One note per reason for `runs with notes`; for `cannot run here`, the sentence naming the cause comes first. */
  notes: string[];
  /** Module or construct that makes the lesson unable to run here. Empty unless `cannot run here`. */
  causes: string[];
  engine: EngineKind;
  runOffered: boolean;
  /** Which runner shows the lesson. `html` for type `html`, `python` for every other type. */
  runner: "python" | "html";
}

/**
 * What the Engine_Table records (docs/engine-table.json and docs/runtime-fidelity.md).
 * `rejectedModules` lists modules an engine fails to import in the Runner's configuration;
 * `rejectedConstructs` lists constructs it fails on; `differingConstructs` lists constructs
 * it runs with a difference. The Runner's own emulator provides `sense_hat`, so that module is
 * handled as an emulated module and never as rejected.
 */
export const ENGINE_FACTS: EngineTableFacts = {
  rejectedModules: {
    stock: ["processing", ...SKULPT_MISSING_MODULES],
    fork: [...SKULPT_MISSING_MODULES],
  },
  rejectedConstructs: {
    stock: ["turtle-color-int-form", "addshape-image"],
    fork: [],
  },
  differingConstructs: { stock: [], fork: [] },
};

/** Measured cause per rejected module or construct, from the Engine_Table. */
export const FACT_CAUSES: Record<string, string> = {
  processing:
    "the stock engine failed the processing fixture (ExternalError: TypeError: Cannot set properties of undefined (setting 'logger')), and the fork needs the canvas the Runner provides",
  "turtle-color-int-form": "the stock engine raised ValueError: bad color sequence",
  "addshape-image": "the stock engine raised a TypeError in addshape()",
  "emoji-literal": "the engine rejected a non-ASCII string literal (SyntaxError)",
};

const CONSTRUCT_LABEL: Record<ConstructId, string> = {
  "turtle-color-int-form": "turtle colour given as three integers",
  "addshape-image": "turtle addshape()",
  "processing-module": "the processing module",
  "turtle-handlers": "turtle onclick/onkey handlers",
  "emoji-literal": "a non-ASCII string literal",
  "fstring-literal": "an f-string",
  "sense-hat-module": "the sense_hat module",
  "turtle-color-variable-form": "turtle colour given through variables",
  "turtle-color-tuple-variable": "turtle colour given as a tuple variable",
  "loadimage-asset": "loadImage of an asset",
  "print-statement": "a print statement",
  "raw-input": "raw_input()",
  "integer-division": "division of integers",
  "hashbang-python2": "a #! line for Python 2",
  "hashbang-python3": "a #! line for Python 3",
  "version-comment-python2": "a `# python 2` line",
};

/** Constructs whose rejection is recorded as `rejectedConstructs` entries by construct id. */
const CONSTRUCT_FACT_ID: Partial<Record<ConstructId, string>> = {
  "turtle-color-int-form": "turtle-color-int-form",
  "addshape-image": "addshape-image",
  "emoji-literal": "emoji-literal",
};

export interface ClassifyOptions {
  /** Engine table facts. Defaults to ENGINE_FACTS. */
  facts?: EngineTableFacts;
  /** Causes that replace or add to FACT_CAUSES, for example a measured failure to create the Processing canvas. */
  causes?: Record<string, string>;
  /** Overrides the type segment used for the language check (the index's type, for example `html`). */
  type?: string;
}

function emptyResult(engine: EngineKind): LessonFidelity {
  return { fidelityClass: "runs here", notes: [], causes: [], engine, runOffered: true, runner: "python" };
}

/**
 * Predict how a lesson will run: exactly one Fidelity_Class with notes. Pure, never throws,
 * and returns the same result for the same input (no clock, no randomness).
 */
export function classifyLessonFidelity(lesson: ClassifiableLesson, options: ClassifyOptions = {}): LessonFidelity {
  try {
    return classifyUnsafe(lesson, options);
  } catch {
    return {
      fidelityClass: "cannot run here",
      notes: ["The lesson could not be analysed, so it isn't offered to run."],
      causes: ["analysis failed"],
      engine: DEFAULT_ENGINE,
      runOffered: false,
      runner: "python",
    };
  }
}

function classifyUnsafe(lesson: ClassifiableLesson, options: ClassifyOptions): LessonFidelity {
  const facts = options.facts ?? ENGINE_FACTS;
  const causeText: Record<string, string> = { ...FACT_CAUSES, ...(options.causes ?? {}) };
  const files = Array.isArray(lesson?.files) ? lesson.files : [];
  const type = options.type ?? lesson?.language ?? "python";
  const code = files.map((f) => (typeof f?.content === "string" ? f.content : "")).join("\n");
  const imports = files.flatMap((f) => scanImports(typeof f?.content === "string" ? f.content : ""));
  const constructs = scanConstructs(code, imports);
  const { engine } = chooseEngine(constructs, type);
  const out = emptyResult(engine);

  if (type === "html") return classifyHtmlLesson(lesson, out);

  if (type !== "python" && type !== "python3") {
    out.fidelityClass = "cannot run here";
    out.causes = [`type ${type === "" ? "(none)" : type}`];
    out.notes = [FIDELITY_TEXT_UNSUPPORTED];
    out.runOffered = false;
    return out;
  }

  // Causes: modules and constructs the chosen engine is recorded as rejecting.
  const causes: string[] = [];
  const reasons: string[] = [];
  const rejectedModules = new Set(facts.rejectedModules[engine]);
  for (const mod of imports) {
    if (mod !== "sense_hat" && rejectedModules.has(mod) && !causes.includes(mod)) {
      causes.push(mod);
      reasons.push(`The module "${mod}" isn't available here${causeText[mod] !== undefined ? `: ${causeText[mod]}` : " (an import of it failed under both engines when measured)"}.`);
    }
  }
  const rejectedConstructs = new Set(facts.rejectedConstructs[engine]);
  for (const c of constructs) {
    const factId = CONSTRUCT_FACT_ID[c];
    if (factId !== undefined && rejectedConstructs.has(factId)) {
      const label = CONSTRUCT_LABEL[c];
      causes.push(label);
      reasons.push(`The construct ${label} isn't supported here${causeText[factId] !== undefined ? `: ${causeText[factId]}` : ""}.`);
    }
  }
  if (causes.length > 0) {
    out.fidelityClass = "cannot run here";
    out.causes = causes;
    out.notes = reasons;
    out.runOffered = false;
    return out;
  }

  // Notes: things that run, with a difference or a caveat.
  const notes: string[] = [];
  const names = lesson.assetNames ?? [];
  const refs = lesson.assetReferences ?? [];
  const assetCount = Math.max(names.length, refs.length);
  if (assetCount > 0) {
    notes.push(
      assetsNote(names.length >= refs.length ? [...names] : refs.map((r) => r.name)) +
        " Archived images load only if the visitor turns on archived image mode.",
    );
  }
  const circular = scanCircularImports(files);
  if (circular.length > 0) notes.push(circularImportNote(circular));
  if (imports.includes("sense_hat")) {
    notes.push(SENSE_HAT_NOTE);
    const unsupportedCalls = scanSenseHatCallNames(code);
    if (unsupportedCalls.length > 0) {
      notes.push(
        `Calls found that the emulator doesn't support, no value will be returned: ${unsupportedCalls.map((n) => `${n}()`).join(", ")}.`,
      );
    }
  }
  const differing = new Set(facts.differingConstructs[engine]);
  for (const c of constructs) {
    const factId = CONSTRUCT_FACT_ID[c] ?? c;
    if (differing.has(factId)) notes.push(`${CONSTRUCT_LABEL[c]} runs with a difference on this engine (docs/runtime-fidelity.md).`);
  }
  if (type === "python3") notes.push(FIDELITY_TEXT_PYTHON3);

  out.notes = notes;
  out.fidelityClass = notes.length > 0 ? "runs with notes" : "runs here";
  return out;
}

/**
 * Names called on a SenseHat object that the emulator does not support. Duplicated here in
 * a few lines (the emulator lives in app/ and core may not import from it); both are checked
 * against the same supported list by a test.
 */
export const SENSE_HAT_SUPPORTED_CALLS: readonly string[] = [
  "SenseHat",
  "clear",
  "set_pixel",
  "get_pixel",
  "set_pixels",
  "get_pixels",
  "show_message",
  "show_letter",
  "get_temperature",
  "get_temperature_from_pressure",
  "get_temperature_from_humidity",
  "get_humidity",
  "get_pressure",
  "set_rotation",
  "flip_h",
  "flip_v",
  "gamma_reset",
  "has_colour_sensor",
  "set_imu_config",
  "get_orientation",
  "get_orientation_degrees",
  "get_orientation_radians",
  "get_compass",
  "get_compass_raw",
  "get_gyroscope",
  "get_gyroscope_raw",
  "get_accelerometer",
  "get_accelerometer_raw",
  "get_events",
  "wait_for_event",
  "close",
];

function scanSenseHatCallNames(code: string): string[] {
  const found: string[] = [];
  const names = new Set<string>();
  for (const m of code.matchAll(/^\s*([A-Za-z_]\w*)\s*=\s*(?:[A-Za-z_]\w*\.)?SenseHat\s*\(/gm)) {
    if (m[1] !== undefined) names.add(m[1]);
  }
  const add = (method: string | undefined): void => {
    if (method !== undefined && !SENSE_HAT_SUPPORTED_CALLS.includes(method) && !found.includes(method)) found.push(method);
  };
  for (const name of names) {
    for (const m of code.matchAll(new RegExp(`(?<![\\w.])${name}\\s*\\.\\s*([A-Za-z_]\\w*)\\s*\\(`, "g"))) add(m[1]);
  }
  for (const m of code.matchAll(/SenseHat\s*\(\s*\)\s*\.\s*([A-Za-z_]\w*)\s*\(/g)) add(m[1]);
  return found;
}

/**
 * Class of a lesson of type `html` (Req 49.8). It reads the same scan that the runner page reads,
 * so the class and the page cannot disagree. `runs here` when the page needs nothing from outside,
 * `runs with notes` when it needs images, names hosts, refers to files the lesson lacks or has links
 * that lead out, and `cannot run here` when there is no `.html` file or every one is empty.
 */
function classifyHtmlLesson(lesson: ClassifiableLesson, out: LessonFidelity): LessonFidelity {
  const files = Array.isArray(lesson?.files) ? lesson.files : [];
  const refs = lesson.assetReferences ?? [];
  const names = lesson.assetNames ?? [];
  const assetRefs = refs.length > 0 ? refs : names.map((name) => ({ name, url: "" }));
  const scan = scanHtmlLesson(files, assetRefs);
  out.runner = "html";
  if (scan.pages.length === 0 || scan.allEmpty) {
    out.fidelityClass = "cannot run here";
    out.causes = [scan.pages.length === 0 ? "no .html file in the lesson" : "every .html file is empty"];
    out.notes = [scan.pages.length === 0 ? "The lesson has no .html file, so there is no page to show." : "Every .html file in the lesson is empty, so there is no page to show."];
    out.runOffered = false;
    return out;
  }
  const notes: string[] = [];
  if (scan.assetsUsed.length > 0) {
    notes.push(`${assetsNote(scan.assetsUsed)} Archived images load only if the visitor turns on archived image mode.`);
  }
  if (scan.hosts.length > 0) {
    notes.push(
      `The page refers to ${scan.hosts.length === 1 ? "1 external host" : `${scan.hosts.length} external hosts`}: ${scan.hosts.map((h) => h.host).join(", ")}. Nothing is requested from them unless each one is allowed.`,
    );
  }
  if (scan.missing.length > 0) {
    notes.push(`The page refers to ${scan.missing.length === 1 ? "a file" : "files"} the lesson doesn't have: ${scan.missing.join(", ")}.`);
  }
  if (scan.linksOut.length > 0) {
    const k = scan.linksOut.length;
    notes.push(k === 1 ? "1 link leads out of the lesson and isn't followed here." : `${k} links lead out of the lesson and aren't followed here.`);
  }
  for (const n of scan.notes) notes.push(n);
  out.notes = notes;
  out.fidelityClass = notes.length > 0 ? "runs with notes" : "runs here";
  return out;
}

/** Sentence for a lesson that cannot run here: names the cause, says what is shown instead. */
export function cannotRunMessage(result: LessonFidelity): string {
  const named = result.causes.join(", ");
  return `This lesson cannot run here: ${named}. Its files are shown as read-only text.`;
}

/**
 * The type sentence to show beside the class: empty when the lesson's notes already say it, so a
 * python3 lesson reads the python3 sentence once (Req 34.4).
 */
export function typeTextFor(verdict: Pick<LessonFidelity, "notes">, typeText: string): string {
  return verdict.notes.includes(typeText) ? "" : typeText;
}

/** The one-sentence caveat shown beside every fidelity class. */
export const FIXTURE_CAVEAT =
  "The checks behind these labels ran original test lessons, not this one. A label predicts; it doesn't show this lesson prints what it printed on Trinket.";
