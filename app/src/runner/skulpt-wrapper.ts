/**
 * Skulpt wrapper (Req 5.2, 5.5, 5.6, 5.7, 5.9, 6.5, 6.6).
 *
 * Two layers:
 *  - Pure functions (no DOM, no `Sk` global): file resolution for Skulpt's `read`
 *    hook, traceback mapping, import-error wording, error formatting. Unit-testable
 *    with Skulpt exceptions mocked as plain objects.
 *  - `initSkulpt` / `runProgram` / `requestStop`, which talk to the `Sk` global
 *    (loaded by runner.html from vendor/skulpt/) and to a RunnerEnv.
 *
 * All text reaches the page by text assignment (Text nodes / textContent). Nothing
 * here uses innerHTML.
 */

import { futureFor, type RulesName } from "../../../core/src/language-rules";
import { OUTPUT_CAP_CHARS, OUTPUT_REDRAW_MS, OutputTail } from "../../../core/src/output-cap";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RunnerFile {
  name: string;
  content: string;
}

export interface RunError {
  /** Python exception class name, e.g. "NameError". */
  type: string;
  message: string;
  /** Lesson file name of the innermost lesson frame, or null if none. */
  file: string | null;
  /** 1-based line in that file, or null if none. */
  line: number | null;
  /** Set for import errors: the module that could not be imported. */
  missingModule?: string;
  /** Set for import errors: runtime-origin statement naming the module. */
  runtimeNote?: string;
}

export type RunResult =
  | { status: "ok" }
  | { status: "error"; error: RunError }
  | { status: "stopped" };

/** Where output goes. Implemented over a DOM element by `createTextOutput`. */
export interface OutputSink {
  clear(): void;
  append(text: string): void;
  /** Draws what is waiting now. Optional: a sink that draws at once has nothing to do. */
  flush?(): void;
}

export interface RunnerEnv {
  output: OutputSink;
  /**
   * Element (or element id) Skulpt's turtle module draws into. Skulpt appends
   * its own <canvas> elements inside this target.
   */
  turtleTarget?: unknown;
  /**
   * `Sk.TurtleGraphics.assets` and the image module's proxy: name to image. Absent means the
   * lesson's assets are unavailable and no request is made for them.
   */
  assets?: (name: string) => unknown;
  /** Text written to the output pane right after it is cleared for a run (for example, notes about assets). */
  startNotes?: () => string;
  /** Text added to the error shown when a run stops with `error` (for example, why an image was missing). */
  errorNote?: (error: RunError) => string | undefined;
  /** Shows an in-page prompt, resolves with the entered text. Rejects on cancel. */
  promptForInput(promptText: string): Promise<string>;
  /**
   * Called when the run state changes. Optional. `outcome` comes with "finished" (what the program printed)
   * and "error" (the error type, message and place), cut to OUTCOME_CHARS.
   */
  onState?(state: "running" | "finished" | "stopped" | "error", outcome?: string): void;
}

// ---------------------------------------------------------------------------
// Pure: file resolution
// ---------------------------------------------------------------------------

/**
 * Normalise a path Skulpt passes to `read`: backslashes to slashes, leading
 * "./" and "/" removed. "./helper.py", "/helper.py" and "helper.py" all become "helper.py".
 */
export function normalizeReadPath(path: string): string {
  let p = path.replace(/\\/g, "/");
  while (p.startsWith("./")) p = p.slice(2);
  while (p.startsWith("/")) p = p.slice(1);
  return p;
}

/**
 * Look a path up in the lesson files, then in Skulpt's built-in files.
 * Matching is on the whole normalised name, never on a stem: a request for
 * "./helper.js" (which Skulpt makes before "./helper.py") must not be answered
 * with helper.py's source. Returns undefined when nothing matches.
 */
export function lookupFile(
  path: string,
  files: readonly RunnerFile[],
  builtinFiles: Readonly<Record<string, string>> | undefined,
): string | undefined {
  const wanted = normalizeReadPath(path);
  for (const f of files) {
    if (normalizeReadPath(f.name) === wanted) return f.content;
  }
  if (builtinFiles) {
    // Own-property checks only, so "constructor" and similar never match.
    if (Object.prototype.hasOwnProperty.call(builtinFiles, path)) return builtinFiles[path];
    if (Object.prototype.hasOwnProperty.call(builtinFiles, wanted)) return builtinFiles[wanted];
  }
  return undefined;
}

/**
 * The `Sk.read` implementation. Throws the string "File not found: '<path>'"
 * (as Skulpt's own default does) when the file is unknown.
 */
export function readFileOrThrow(
  path: string,
  files: readonly RunnerFile[],
  builtinFiles: Readonly<Record<string, string>> | undefined,
): string {
  const found = lookupFile(path, files, builtinFiles);
  if (found === undefined) throw `File not found: '${path}'`;
  return found;
}

// ---------------------------------------------------------------------------
// Pure: error mapping
// ---------------------------------------------------------------------------

/** Filename Skulpt records for the main module (see runProgram). */
export const MAIN_MODULE_NAME = "<stdin>";

interface TracebackFrame {
  lineno?: unknown;
  filename?: unknown;
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : undefined;
}

/** Python str objects carry their text in `.v`; accept plain strings too. */
function pyText(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  const r = asRecord(v);
  if (r && typeof r["v"] === "string") return r["v"];
  return undefined;
}

function exceptionTypeName(err: Record<string, unknown>): string {
  const direct = err["tp$name"];
  if (typeof direct === "string" && direct !== "") return direct;
  const ty = asRecord(err["ob$type"]);
  const viaType = ty?.["tp$name"];
  if (typeof viaType === "string" && viaType !== "") return viaType;
  const ctor = err["constructor"];
  const ctorName = typeof ctor === "function" ? ctor.name : undefined;
  if (typeof ctorName === "string" && ctorName !== "" && ctorName !== "Object") return ctorName;
  return "Error";
}

function exceptionMessage(err: Record<string, unknown>): string {
  const args = asRecord(err["args"]);
  const list = args?.["v"];
  if (Array.isArray(list) && list.length > 0) {
    const parts = list.map((x) => pyText(x)).filter((x): x is string => x !== undefined);
    if (parts.length > 0) return parts[0] ?? "";
  }
  if (typeof err["message"] === "string") return err["message"];
  return "";
}

/**
 * Turn a traceback filename into a lesson file name, or undefined when the
 * frame is not in a lesson file (e.g. a stdlib module).
 */
export function lessonFileForFrame(
  filename: unknown,
  lessonFileNames: readonly string[],
  mainFile: string,
): string | undefined {
  if (typeof filename !== "string") return undefined;
  if (filename === MAIN_MODULE_NAME || filename === `${MAIN_MODULE_NAME}.py`) return mainFile;
  const wanted = normalizeReadPath(filename);
  for (const n of lessonFileNames) {
    if (normalizeReadPath(n) === wanted) return n;
  }
  return undefined;
}

/**
 * Module name from an import error message such as "No module named numpy".
 * Returns undefined when the text is not of that shape.
 */
export function missingModuleFromMessage(message: string): string | undefined {
  const m = /No module named ['"]?([A-Za-z_][\w.]*)['"]?/.exec(message);
  return m?.[1];
}

export function isImportErrorType(typeName: string): boolean {
  return typeName === "ImportError" || typeName === "ModuleNotFoundError";
}

let runtimeLabelText = "Skulpt 1.2.0";

/** Name and version of the engine running the lesson, used in error wording. */
export function setRuntimeLabel(label: string): void {
  runtimeLabelText = label;
}

/**
 * Runtime-origin statement for an import error (Req 6.6). Names the module and
 * says the failure comes from the browser runtime, not from the lesson copy.
 */
export function importErrorStatement(moduleName: string, runtimeLabel = runtimeLabelText): string {
  return (
    `The module "${moduleName}" isn't available in this browser runtime (${runtimeLabel}). ` +
    `This failure comes from the browser runtime and not necessarily from the original lesson. ` +
    `It isn't a problem with the lesson copy.`
  );
}

/**
 * Map a caught Skulpt exception (or anything thrown) to RunError.
 * The file and line come from the innermost traceback frame that belongs to a
 * lesson file. Skulpt appends frames while unwinding, so index 0 is innermost.
 */
export function mapSkulptError(
  thrown: unknown,
  lessonFileNames: readonly string[],
  mainFile: string,
): RunError {
  const err = asRecord(thrown);
  if (!err) {
    return { type: "Error", message: String(thrown), file: null, line: null };
  }
  const type = exceptionTypeName(err);
  let message = exceptionMessage(err);

  let file: string | null = null;
  let line: number | null = null;
  const tb = err["traceback"];
  if (Array.isArray(tb)) {
    for (const raw of tb as TracebackFrame[]) {
      const frame = asRecord(raw);
      if (!frame) continue;
      const name = lessonFileForFrame(frame["filename"], lessonFileNames, mainFile);
      if (name === undefined) continue;
      const ln = frame["lineno"];
      file = name;
      line = typeof ln === "number" && Number.isFinite(ln) && ln >= 1 ? Math.floor(ln) : null;
      break;
    }
  }

  const out: RunError = { type, message, file, line };
  if (isImportErrorType(type)) {
    const moduleName = missingModuleFromMessage(message) ?? (message !== "" ? message : "unknown");
    out.missingModule = moduleName;
    out.runtimeNote = importErrorStatement(moduleName);
  }
  if (message === "" && type === "Error") message = "unknown error";
  out.message = message;
  return out;
}

/**
 * Address `Sk.imageProxy` returns for what the Runner holds for a name: a string as it is, a
 * loaded image by its `src`, anything else the empty data URI (no request, the load fails).
 */
export function assetAddress(have: unknown): string {
  if (typeof have === "string") return have;
  const src = typeof have === "object" && have !== null ? (have as { src?: unknown }).src : undefined;
  return typeof src === "string" && src !== "" ? src : "data:,";
}

/** Longest outcome line handed to onState. */
export const OUTCOME_CHARS = 400;

/** The text the program has printed in the current run (program output only, no notes), cut to OUTCOME_CHARS. */
let printedText = "";

function cutOutcome(text: string): string {
  const t = text.trim();
  return t.length > OUTCOME_CHARS ? `${t.slice(0, OUTCOME_CHARS - 1)}…` : t;
}

/** One line for an error: "TypeError: message (main.py, line 3)". */
export function errorOutcome(e: RunError): string {
  const head = e.message !== "" ? `${e.type}: ${e.message}` : e.type;
  const where = e.file !== null ? ` (${e.file}${e.line !== null ? `, line ${e.line}` : ""})` : "";
  return cutOutcome(`${head}${where}`);
}

/** Plain-text rendering of a RunError for the output pane. */
export function formatRunError(e: RunError): string {
  const where =
    e.file !== null ? `\n  in ${e.file}${e.line !== null ? `, line ${e.line}` : ""}` : "";
  const head = e.message !== "" ? `${e.type}: ${e.message}` : e.type;
  const note = e.runtimeNote !== undefined ? `\n${e.runtimeNote}` : "";
  return `${head}${where}${note}\n`;
}

// ---------------------------------------------------------------------------
// Skulpt-facing code
// ---------------------------------------------------------------------------

/** Thrown from the suspension handler to end a run; never visible to Python code. */
class RunStopped extends Error {
  constructor() {
    super("stopped");
    this.name = "RunStopped";
  }
}

/** Milliseconds of Python execution between yields to the browser event loop. */
export const YIELD_LIMIT_MS = 100;

let env: RunnerEnv | undefined;
let running = false;
let stopRequested = false;
let rejectPendingPrompt: (() => void) | undefined;

function getSk(): SkulptApi {
  const sk = (globalThis as { Sk?: SkulptApi }).Sk;
  if (!sk) throw new Error("Skulpt is not loaded");
  return sk;
}

/** Supply the output sink, turtle target and prompt. Call once before runProgram. */
export function initSkulpt(newEnv: RunnerEnv): void {
  env = newEnv;
}

/**
 * Ask the current run to end. Takes effect at the next Skulpt suspension
 * (at most about YIELD_LIMIT_MS of Python execution later) or immediately if
 * the program is waiting in input(). The host's reload is the hard stop.
 */
export function requestStop(): void {
  stopRequested = true;
  rejectPendingPrompt?.();
}

export function isRunning(): boolean {
  return running;
}

/**
 * Run `mainFile` from `files`. Clears previous output first (Req 5.9).
 * Never throws for problems in the lesson; those come back as a typed result,
 * and are also written to the output pane (Req 5.7).
 */
export async function runProgram(
  files: readonly RunnerFile[],
  mainFile: string,
  options: { rules?: RulesName; needsPython3Switch?: boolean } = {},
): Promise<RunResult> {
  if (!env) throw new Error("initSkulpt must be called before runProgram");
  const runEnv = env;
  if (running) {
    return {
      status: "error",
      error: { type: "RunnerBusy", message: "A program is already running.", file: null, line: null },
    };
  }

  const main = files.find((f) => normalizeReadPath(f.name) === normalizeReadPath(mainFile));
  runEnv.output.clear();
  printedText = "";
  const notes = runEnv.startNotes?.();
  if (notes !== undefined && notes !== "") runEnv.output.append(notes);
  if (!main) {
    const error: RunError = {
      type: "FileNotFoundError",
      message: `Main file not found: '${mainFile}'`,
      file: null,
      line: null,
    };
    runEnv.output.append(formatRunError(error));
    return { status: "error", error };
  }

  const sk = getSk();
  const names = files.map((f) => f.name);
  running = true;
  stopRequested = false;
  runEnv.onState?.("running");

  try {
    sk.configure({
      output: (text: string) => {
        if (printedText.length <= OUTCOME_CHARS) printedText += text;
        runEnv.output.append(text);
      },
      read: (path: string) => readFileOrThrow(path, files, sk.builtinFiles?.files),
      inputfun: (promptText: unknown) => {
        if (stopRequested) return Promise.reject(new RunStopped());
        const p = runEnv.promptForInput(typeof promptText === "string" ? promptText : pyText(promptText) ?? "");
        return new Promise<string>((resolve, reject) => {
          rejectPendingPrompt = () => reject(new RunStopped());
          p.then(
            (v) => {
              rejectPendingPrompt = undefined;
              resolve(v);
            },
            () => {
              rejectPendingPrompt = undefined;
              reject(new RunStopped());
            },
          );
        });
      },
      inputfunTakesPrompt: true,
      __future__: futureFor({ python2: sk.python2, python3: sk.python3 }, options.rules ?? "python3", { needsPython3Switch: options.needsPython3Switch === true }),
      // Yield to the event loop regularly so Stop and the page stay responsive.
      // No execLimit: a long-running lesson is allowed to run; Stop ends it.
      yieldLimit: YIELD_LIMIT_MS,
      execLimit: null,
    });
    // Skulpt's open() reads a DOM element by id when Sk.inBrowser is true and only calls
    // Sk.read otherwise. Lesson files are not DOM elements, so route open() through the
    // `read` callback above (the lesson files). Sk.inBrowser is read nowhere else.
    sk.inBrowser = false;
    sk.TurtleGraphics = {
      ...(sk.TurtleGraphics ?? {}),
      target: runEnv.turtleTarget,
      // Always a function, so a lesson's asset name never turns into a request by the engine.
      assets: (name: string) => runEnv.assets?.(name),
    };
    // `loadImage` of the processing module and the image module ask this function for the
    // address to load a name from. Without it they request the name itself. The answer is the
    // archived address when the Runner holds the image (the Runner keeps loaded `Image`
    // objects, so the address is their `src`), and a data URI otherwise, which fails without any
    // request.
    (sk as { imageProxy?: unknown }).imageProxy = (name: string) => assetAddress(runEnv.assets?.(name));
    sk.lastYield = Date.now();

    await sk.misceval.asyncToPromise(
      () => sk.importMainWithBody(MAIN_MODULE_NAME, false, main.content, true),
      {
        // Called on every suspension, including Skulpt's own periodic yields.
        // Returning undefined lets Skulpt handle the suspension as usual.
        "*": () => {
          if (stopRequested) throw new RunStopped();
          return undefined;
        },
      },
    );
    // A Processing sketch ends through its own exit(); if that was the Stop control, say so.
    if (stopRequested) throw new RunStopped();
    runEnv.onState?.("finished", cutOutcome(printedText));
    return { status: "ok" };
  } catch (thrown) {
    if (thrown instanceof RunStopped || stopRequested) {
      runEnv.output.append("\n[stopped]\n");
      runEnv.onState?.("stopped");
      return { status: "stopped" };
    }
    const error = mapSkulptError(thrown, names, main.name);
    try {
      const extra = runEnv.errorNote?.(error);
      if (extra !== undefined && extra !== "") {
        error.runtimeNote = error.runtimeNote !== undefined ? `${error.runtimeNote}\n${extra}` : extra;
      }
    } catch {
      // a note must never hide the error itself
    }
    runEnv.output.append(formatRunError(error));
    runEnv.onState?.("error", errorOutcome(error));
    return { status: "error", error };
  } finally {
    running = false;
    stopRequested = false;
    rejectPendingPrompt = undefined;
    runEnv.output.flush?.();
  }
}

// ---------------------------------------------------------------------------
// DOM helpers (only touch the DOM when called)
// ---------------------------------------------------------------------------

/**
 * OutputSink over an element (Req 46). Keeps the tail of the output (OUTPUT_CAP_CHARS) and draws
 * it at most once in OUTPUT_REDRAW_MS, the first draw at once, so a program that prints without
 * a pause neither grows the page without bound nor keeps the browser busy redrawing. The text
 * reaches the page as one Text node's data. `onCut` is called with the dropped count and the
 * kept length when the cut changes, and with 0 when the pane is cleared.
 */
export function createTextOutput(
  el: HTMLElement,
  options: { cap?: number; redrawMs?: number; onCut?: (dropped: number, kept: number) => void } = {},
): OutputSink {
  const tail = new OutputTail(options.cap ?? OUTPUT_CAP_CHARS);
  const redrawMs = options.redrawMs ?? OUTPUT_REDRAW_MS;
  let node: Text = document.createTextNode("");
  el.replaceChildren(node);
  let lastDraw = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reportedDropped = 0;

  const draw = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    lastDraw = Date.now();
    const snap = tail.snapshot();
    node.data = snap.text;
    if (snap.dropped !== reportedDropped) {
      reportedDropped = snap.dropped;
      options.onCut?.(snap.dropped, snap.text.length);
    }
  };

  return {
    clear() {
      tail.clear();
      node = document.createTextNode("");
      el.replaceChildren(node);
      lastDraw = -Infinity;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (reportedDropped !== 0) {
        reportedDropped = 0;
        options.onCut?.(0, 0);
      }
    },
    append(text: string) {
      tail.append(text);
      if (timer !== undefined) return;
      const wait = redrawMs - (Date.now() - lastDraw);
      if (wait <= 0) draw();
      else timer = setTimeout(draw, wait);
    },
    flush: draw,
  };
}

/**
 * In-page prompt for input(): a small labelled group inside `host`. Resolves with
 * the entered text on Enter or on the Send button. Rejects if cancelled with Escape.
 * Removes itself when finished. All values assigned as text.
 *
 * Deliberately not a <form>: the runner frame is sandboxed with `allow-scripts` only,
 * and a sandbox without `allow-forms` blocks form submission before the submit event
 * fires, so a form-based prompt would never resolve there.
 */
export function createInlinePrompt(host: HTMLElement): (promptText: string) => Promise<string> {
  return (promptText: string) =>
    new Promise<string>((resolve, reject) => {
      const box = document.createElement("div");
      box.className = "input-prompt";
      box.setAttribute("role", "group");
      const label = document.createElement("label");
      const labelText = document.createElement("span");
      labelText.textContent = promptText !== "" ? promptText : "Input requested by the program";
      const input = document.createElement("input");
      input.type = "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Send";
      label.append(labelText, " ", input);
      box.append(label, " ", button);
      host.append(box);

      const done = (): void => box.remove();
      const send = (): void => {
        const value = input.value;
        done();
        resolve(value);
      };
      button.addEventListener("click", send);
      box.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && ev.target === input) {
          ev.preventDefault();
          send();
        } else if (ev.key === "Escape") {
          done();
          reject(new Error("cancelled"));
        }
      });
      input.focus();
    });
}
