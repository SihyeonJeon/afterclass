/**
 * Runner page entry (runner.html). Runs in a sandboxed iframe (allow-scripts only,
 * opaque origin) or as a standalone page opened from a replacement link.
 *
 * Lesson data comes only from location.hash or a `load` message from the host page.
 * No network request is made for lesson data. All values reach the DOM as text.
 */

import { decodeFragment, type FragmentPayload } from "../../../core/src/fragment";
import { lessonHeading } from "../../../core/src/lesson-title";
import { cutNote } from "../../../core/src/output-cap";
import { languageRulesFor, rulesNote } from "../../../core/src/language-rules";
import {
  assetAvailability,
  assetsNote,
  chooseEngine,
  ENGINE_FACTS,
  FIXTURE_CAVEAT,
  cannotRunMessage,
  classifyFidelity,
  classifyLessonFidelity,
  scanConstructs,
  type EngineKind,
  missingSkulptModules,
  scanImports,
  typeTextFor,
  type FidelityNote,
} from "../../../core/src/fidelity";
import type { AssetReference } from "../../../core/src/types";
import { createEditor } from "./editor";
import {
  createSenseHatHost,
  createSenseHatView,
  type ImuState,
  type SenseHatHost,
  type StickDirection,
  installSenseHat,
  scanSenseHatCalls,
} from "./sense-hat";
import {
  BLANK_IMAGE_DATA_URI,
  MODE_CONTROL_DESCRIPTION,
  MODE_OFF_LABEL,
  MODE_ON_LABEL,
  assetsUsedBy,
  createAssetLookup,
  describeAssetResult,
  imageFailureNote,
  modeStateText,
  preloadArchivedImages,
  progressText,
  stallText,
  summaryLine,
  type AssetLoadResult,
  type StallInfo,
} from "./archived-images";
import { activateEngine, engineLabel, registerStockEngine } from "./engine-loader";
import {
  createInlinePrompt,
  createTextOutput,
  initSkulpt,
  setRuntimeLabel,
  isRunning,
  requestStop,
  runProgram,
} from "./skulpt-wrapper";
import { RUNNING_STATE_TEXT, assetNamesForNote, chooseMainFile, provenanceFor } from "./runner-model";
import { makeStatus, parseHostCommand, type RunnerState } from "./messages";

/**
 * `runner.html?engine=stock` or `?engine=fork` makes the Runner use that engine. Only
 * `npm run verify:runtime` uses it, to compare the two defaults on the same fixtures. It picks
 * between two static same-origin engines and loads nothing else.
 */
function forcedEngine(): EngineKind | null {
  const v = new URLSearchParams(location.search).get("engine");
  return v === "stock" || v === "fork" ? v : null;
}

function must<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`runner.html is missing #${id}`);
  return el as T;
}

const els = {
  lessonTitle: must("lesson-title"),
  damaged: must("damaged"),
  waiting: must("waiting"),
  lesson: must("lesson"),
  editorHost: must("editor-host"),
  run: must<HTMLButtonElement>("run"),
  stop: must<HTMLButtonElement>("stop"),
  runState: must("run-state"),
  output: must("output"),
  outputCut: must("output-cut"),
  promptHost: must("prompt-host"),
  turtle: must("turtle"),
  provenance: must("provenance"),
  provText: must("prov-text"),
  provLink: must<HTMLAnchorElement>("prov-link"),
  provUrl: must("prov-url"),
  fidelity: must("fidelity-note"),
  imports: must("imports-note"),
  assets: must("assets-note"),
  engine: must("engine-note"),
  assetsSection: must("assets-section"),
  assetsModeState: must("assets-mode-state"),
  assetsModeToggle: must<HTMLButtonElement>("assets-mode-toggle"),
  assetsModeDesc: must("assets-mode-desc"),
  assetsList: must("assets-list"),
  assetsProgress: must("assets-progress"),
  assetsStall: must("assets-stall"),
  assetsStallText: must("assets-stall-text"),
  assetsStallContinue: must<HTMLButtonElement>("assets-stall-continue"),
  assetsStallSkip: must<HTMLButtonElement>("assets-stall-skip"),
  processingSection: must("processing-section"),
  processing: must("processing"),
  senseHat: must("sense-hat"),
  senseMatrix: must("sense-hat-matrix"),
  senseReadings: must("sense-hat-readings"),
  senseMessage: must("sense-hat-message"),
  senseUnsupported: must("sense-hat-unsupported"),
  live: must("live"),
};

const editor = createEditor({});
els.editorHost.append(editor.element);
let cutAnnounced = false;
const output = createTextOutput(els.output, {
  onCut(dropped, kept) {
    const note = cutNote(dropped, kept);
    els.outputCut.textContent = note;
    els.outputCut.hidden = note === "";
    // Said once per run: a flood changes the count many times a second.
    if (note === "") cutAnnounced = false;
    else if (!cutAnnounced) {
      cutAnnounced = true;
      announce("The program printed more than the pane keeps. The start of the output is dropped.");
    }
  },
});

let fidelity: FidelityNote | null = null;
let mainFile: string | null = null;
let skulptReady = false;
let engineReady: Promise<boolean> = Promise.resolve(true);
let engineOk = true;
let lessonLanguage = "";

/** Engine and language-rules sentences for the current files (the rules read the main file as it is now). */
function engineNoteText(): string {
  const main = mainFile === null ? undefined : editor.getFiles().find((f) => f.name === mainFile);
  const rules = languageRulesFor(lessonLanguage, main?.content ?? "");
  return `Python engine for this lesson: ${engineLabel(currentEngine)}. ${rulesNote(rules)}`;
}
let usesSenseHat = false;
let assetRefs: AssetReference[] = [];
let captureTimestamp = "";
let imageMode = false;
let lessonCode = "";
let assetLookup: ((name: string) => unknown) | undefined;
let startNotesText = "";
let failedImages: string[] = [];
let usesProcessing = false;
let senseBefore: string[] = [];
let currentEngine: EngineKind = "stock";
const senseView = createSenseHatView({
  matrix: els.senseMatrix,
  readings: els.senseReadings,
  message: els.senseMessage,
  unsupported: els.senseUnsupported,
});

// ---------------------------------------------------------------------------
// Messaging with the host page
// ---------------------------------------------------------------------------

function post(state: RunnerState, detail?: string, outcome?: string): void {
  if (window.parent === window) return;
  // The host origin is unknown to an opaque-origin frame, so the target is "*".
  // Status messages carry no lesson content beyond a short error line.
  window.parent.postMessage(makeStatus(state, detail, outcome), "*");
}

function announce(text: string): void {
  els.live.textContent = text;
}

function setRunState(text: string): void {
  els.runState.textContent = text;
}

// ---------------------------------------------------------------------------
// Loading a lesson
// ---------------------------------------------------------------------------

function showDamaged(): void {
  fidelity = null;
  mainFile = null;
  els.lesson.hidden = true;
  els.waiting.hidden = true;
  els.damaged.hidden = false;
  els.lessonTitle.textContent = "Lesson unavailable";
  document.title = "Lesson unavailable";
  announce("This link is damaged. Nothing was run.");
  post("damaged");
}

function renderProvenance(p: FragmentPayload): void {
  const prov = provenanceFor(p);
  els.provText.textContent = prov.text;
  if (p.demo === true) {
    els.provLink.removeAttribute("href");
    els.provLink.hidden = true;
    els.provUrl.hidden = true;
    return;
  }
  const url = prov.url;
  if (url !== null) {
    els.provLink.href = url;
    els.provLink.textContent = "View the capture on the Wayback Machine";
    els.provLink.hidden = false;
    // Also shown as text: a sandboxed frame without allow-popups cannot open the link.
    els.provUrl.textContent = url;
    els.provUrl.hidden = false;
  } else {
    els.provLink.removeAttribute("href");
    els.provLink.hidden = true;
    els.provUrl.textContent = "The capture address isn't valid, so no Wayback link is shown.";
    els.provUrl.hidden = false;
  }
}

let assetNoteBase = "";
/** Result per asset name from the last preload of this lesson (Req 32.2). */
let assetResults = new Map<string, AssetLoadResult>();

/** Asset list, mode state and control. Nothing is requested here. */
function renderAssets(): void {
  const hasAssets = assetRefs.length > 0;
  els.assetsSection.hidden = !hasAssets;
  els.assets.textContent = [assetNoteBase, hasAssets ? modeStateText(imageMode) : ""].filter((t) => t !== "").join(" ");
  els.assets.hidden = els.assets.textContent === "";
  els.assetsModeState.textContent = modeStateText(imageMode);
  els.assetsModeToggle.textContent = imageMode ? MODE_ON_LABEL : MODE_OFF_LABEL;
  els.assetsModeToggle.setAttribute("aria-pressed", imageMode ? "true" : "false");
  els.assetsModeDesc.textContent = MODE_CONTROL_DESCRIPTION;
  els.assetsList.replaceChildren();
  for (const r of assetRefs) {
    const li = document.createElement("li");
    const got = assetResults.get(r.name);
    li.textContent = `${r.name !== "" ? r.name : "(unnamed asset)"}: ${got !== undefined ? describeAssetResult(got) : assetAvailability(r.url, null)}`;
    els.assetsList.append(li);
  }
}

function loadArchivedImage(url: string, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    signal?.addEventListener("abort", () => {
      img.onload = null;
      img.onerror = null;
      img.src = "";
      reject(new Error("image load cancelled"));
    });
    img.src = url;
  });
}

let preloadAbort: AbortController | null = null;
let answerStall: ((tryRest: boolean) => void) | null = null;

/** The question of Req 37.4: shown once, answered by one of two buttons or by Stop. */
function askAboutTheRest(info: StallInfo): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (tryRest: boolean): void => {
      answerStall = null;
      els.assetsStall.hidden = true;
      resolve(tryRest);
    };
    answerStall = done;
    els.assetsStallText.textContent = stallText(info);
    els.assetsStall.hidden = false;
    els.assetsStallContinue.focus();
    announce(stallText(info));
  });
}

/**
 * Called at the start of a run. Sends requests only while the mode is on, for every asset of the
 * lesson, a few at a time, and shows the progress. Resolves false when Stop cancelled it.
 */
async function prepareAssets(): Promise<boolean> {
  const failures: string[] = [];
  const control = (preloadAbort = new AbortController());
  const total = assetRefs.filter((r) => r.name !== "" && r.url !== "").length;
  if (imageMode && total > 0) {
    els.assetsProgress.hidden = false;
    els.assetsProgress.textContent = progressText({ loaded: 0, failed: 0, total });
    announce(`Loading ${total} archived ${total === 1 ? "image" : "images"}.`);
  }
  const result = await preloadArchivedImages({
    mode: imageMode,
    assets: assetRefs,
    captureTimestamp,
    loadImage: loadArchivedImage,
    blank: () => loadArchivedImage(BLANK_IMAGE_DATA_URI),
    signal: control.signal,
    onStall: askAboutTheRest,
    onProgress: (p) => {
      if (!imageMode) return;
      const text = progressText(p);
      els.assetsProgress.textContent = text;
      setRunState(`Loading images: ${text}`);
    },
  });
  preloadAbort = null;
  const cancelled = control.signal.aborted;
  assetLookup = imageMode ? createAssetLookup(result.images) : undefined;
  failedImages = result.failed;
  for (const r of result.failed) failures.push(r);
  assetResults = new Map(result.results.map((r) => [r.name, r]));
  if (imageMode && result.results.length > 0) {
    renderAssets();
    const done = summaryLine(result.results);
    els.assetsProgress.textContent = cancelled ? `Stopped while loading images. ${done}` : done;
    announce(done);
  }
  // The program's output keeps only what went wrong; the summary is in the images section.
  startNotesText =
    imageMode && result.results.length > 0
      ? failures.map((n) => `[archived images] "${n}" couldn't be loaded from web.archive.org; the program continues without it.\n`).join("")
      : "";
  return !cancelled;
}

function loadPayload(p: FragmentPayload): void {
  els.damaged.hidden = true;
  els.waiting.hidden = true;
  els.lesson.hidden = false;
  els.output.textContent = "";
  els.promptHost.replaceChildren();
  els.turtle.replaceChildren();
  setRunState("Not running");

  const title = lessonHeading(p.name, p.originalUrl);
  els.lessonTitle.textContent = title;
  document.title = `${title} (archived copy)`;

  const typeNote = classifyFidelity(p.language);
  // Facts for this page: when the Processing canvas container is missing, no engine here can
  // provide the processing module, so the lesson is classified accordingly (Req 18.4).
  const canvasOk = document.getElementById("processing") !== null && typeof document.createElement("canvas").getContext === "function";
  const verdict = classifyLessonFidelity(
    { files: p.files, language: p.language, assetNames: p.assetNames ?? [], assetReferences: p.assetReferences ?? [] },
    canvasOk
      ? {}
      : {
          facts: { ...ENGINE_FACTS, rejectedModules: { stock: ENGINE_FACTS.rejectedModules.stock, fork: [...ENGINE_FACTS.rejectedModules.fork, "processing"] } },
          causes: { processing: "the Runner couldn't create the Processing canvas in this page" },
        },
  );
  fidelity = { ...typeNote, runOffered: typeNote.runOffered && verdict.runOffered };
  mainFile = chooseMainFile(p.files);
  editor.setFiles(p.files);
  editor.setReadOnly(!fidelity.runOffered);

  els.fidelity.textContent =
    verdict.fidelityClass === "can't run here"
      ? `Fidelity class: ${verdict.fidelityClass}. ${typeNote.runOffered ? cannotRunMessage(verdict) : typeNote.text}`
      : `Fidelity class: ${verdict.fidelityClass}. ${typeTextFor(verdict, typeNote.text)} ${FIXTURE_CAVEAT}`.replace("  ", " ");
  els.imports.textContent = verdict.notes.join(" ");
  els.imports.hidden = els.imports.textContent === "";
  assetRefs = p.assetReferences ?? [];
  captureTimestamp = p.captureTimestamp;
  imageMode = p.archivedImageMode === true && assetRefs.length > 0;
  assetNoteBase = assetsNote(assetNamesForNote(p.assetNames, p.assetsOmitted));
  assetLookup = undefined;
  assetResults = new Map();
  els.assetsProgress.hidden = true;
  els.assetsProgress.textContent = "";
  els.assetsStall.hidden = true;
  renderAssets();

  renderProvenance(p);

  // Engine for this lesson, chosen from the constructs it uses (docs/runtime-fidelity.md).
  const allCode = p.files.map((f) => f.content).join("\n");
  lessonCode = allCode;
  const kind: EngineKind = forcedEngine() ?? chooseEngine(scanConstructs(allCode), p.language).engine;
  currentEngine = kind;
  usesSenseHat = fidelity.runOffered && scanImports(allCode).includes("sense_hat");
  els.senseHat.hidden = !usesSenseHat;
  senseView.reset();
  usesProcessing = fidelity.runOffered && scanImports(allCode).includes("processing");
  els.processingSection.hidden = !usesProcessing;
  // What the lesson shows as its result decides what a narrow screen puts first (runner.css).
  els.lesson.dataset.result = fidelity.runOffered && (usesSenseHat || usesProcessing || scanImports(allCode).includes("turtle")) ? "drawing" : "text";
  els.processing.replaceChildren();
  if (usesSenseHat) {
    senseBefore = scanSenseHatCalls(allCode);
    els.senseUnsupported.textContent = senseUnsupportedText(senseBefore, []);
  }
  lessonLanguage = p.language;
  els.engine.textContent = engineNoteText();
  engineOk = false;
  const thisLoad = (engineReady = activateEngine(kind).then((ok) => {
    if (thisLoad === engineReady) {
      engineOk = ok;
      if (ok) initRuntime();
      if (fidelity?.runOffered) {
        els.run.disabled = !(ok && skulptReady && mainFile !== null);
        if (!ok) setRunState(`The ${engineLabel(kind)} engine didn't load, so this lesson can't run.`);
      }
    }
    return ok;
  }));

  const canRun = false;
  els.run.hidden = !fidelity.runOffered;
  els.stop.hidden = !fidelity.runOffered;
  els.runState.hidden = !fidelity.runOffered;
  els.run.disabled = !canRun;
  els.stop.disabled = true;
  if (fidelity.runOffered && !skulptReady) {
    setRunState("The Python runtime didn't load, so this lesson can't run.");
  }
  announce(`Loaded ${title}.`);
  post("loaded");
}

function loadFragmentText(fragment: string): void {
  if (isRunning()) {
    post("error", "A program is running. Stop it before loading another lesson.");
    return;
  }
  const r = decodeFragment(fragment);
  if (!r.ok) {
    showDamaged();
    return;
  }
  loadPayload(r.payload);
}

// ---------------------------------------------------------------------------
// Run and Stop
// ---------------------------------------------------------------------------

function clearPrompt(): void {
  els.promptHost.replaceChildren();
}

function senseUnsupportedText(before: readonly string[], reached: readonly string[]): string {
  const list = (names: readonly string[]): string => names.map((n) => `${n}()`).join(", ");
  const parts: string[] = [];
  if (before.length > 0) parts.push(`Found in the source before the run, not supported by the emulator: ${list(before)}.`);
  if (reached.length > 0) parts.push(`Reached during the run, no value returned: ${list(reached)}.`);
  return parts.join(" ");
}

/**
 * The Processing_Canvas container exists in runner.html before the program starts. The
 * `processing` module looks the container up by id through `Sk.canvas` and creates its
 * canvas inside it.
 */
function prepareProcessing(): void {
  els.processing.replaceChildren();
  const sk = (globalThis as { Sk?: { canvas?: string } }).Sk;
  if (sk !== undefined) sk.canvas = els.processing.id;
}

/** Ends a running Processing sketch's draw loop. Does nothing when none is running. */
function stopProcessingSketch(): void {
  const p = (globalThis as { Processing?: { getInstanceById(id: string): { exit(): void } | undefined } }).Processing;
  try {
    p?.getInstanceById(`${els.processing.id}-psk`)?.exit();
  } catch {
    // the sketch was already gone
  }
}

/** The orientation the page's controls hold. The emulator reads it on every call, and it stays across runs. */
const imuState: ImuState = { pitch: 0, roll: 0, yaw: 0 };
let senseHost: SenseHatHost | null = null;

function wireSenseControls(): void {
  for (const key of ["pitch", "roll", "yaw"] as const) {
    const input = document.getElementById(`imu-${key}`) as HTMLInputElement | null;
    input?.addEventListener("input", () => {
      const n = Number(input.value);
      imuState[key] = Number.isFinite(n) ? Math.min(359, Math.max(0, Math.round(n))) : 0;
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-stick]")) {
    button.addEventListener("click", () => senseHost?.press(button.dataset.stick as StickDirection));
  }
}

/** The joystick buttons act only while a program runs: that is when a program can receive the events. */
function setStickEnabled(enabled: boolean): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-stick]")) button.disabled = !enabled;
}

function prepareSenseHat(): void {
  senseView.reset();
  els.senseUnsupported.textContent = senseUnsupportedText(senseBefore, []);
  const reached: string[] = [];
  senseHost?.close();
  const host = createSenseHatHost({
    imu: imuState,
    onCallbackError: (m) => output.append(`\n[sense_hat] a joystick callback stopped with an error: ${m}\n`),
    onPixels: (p) => senseView.update(p),
    onReading: (n, v) => senseView.reading(n, v),
    onMessage: (k, t) => senseView.message(k, t),
    onUnsupported: (n) => {
      if (!reached.includes(n)) reached.push(n);
      output.append(`\n[sense_hat] the emulator doesn't support ${n}(); no value was returned.\n`);
      els.senseUnsupported.textContent = senseUnsupportedText(senseBefore, reached);
    },
  });
  // If the engine has no builtin file table the module is not registered, and the lesson
  // gets the ordinary import error (Req 6.11).
  installSenseHat((globalThis as { Sk?: Parameters<typeof installSenseHat>[0] }).Sk ?? {}, host);
  senseHost = host;
}

async function run(): Promise<void> {
  if (isRunning() || preloadAbort !== null || !fidelity?.runOffered || mainFile === null) return;
  if (!(await engineReady) || !engineOk || !skulptReady) return;
  editor.clearMarks();
  els.turtle.replaceChildren();
  clearPrompt();
  els.run.disabled = true;
  els.stop.disabled = false;
  const files = editor.getFiles();
  setRuntimeLabel(engineLabel(currentEngine));
  const proceed = await prepareAssets();
  if (!proceed) {
    els.run.disabled = false;
    els.stop.disabled = true;
    setRunState("Stopped");
    announce("Stopped while loading images. The program didn't start.");
    post("stopped");
    return;
  }
  setRunState("Not running");
  if (usesSenseHat) prepareSenseHat();
  if (usesProcessing) prepareProcessing();
  els.engine.textContent = engineNoteText();
  const main = files.find((f) => f.name === mainFile);
  setStickEnabled(usesSenseHat);
  const result = await runProgram(files, mainFile, {
    rules: languageRulesFor(lessonLanguage, main?.content ?? "").name,
    needsPython3Switch: scanConstructs(files.map((f) => f.content).join("\n")).includes("fstring-literal"),
  });
  clearPrompt();
  setStickEnabled(false);
  senseHost?.close();
  els.run.disabled = false;
  els.stop.disabled = true;
  if (result.status === "error" && result.error.file !== null && result.error.line !== null) {
    editor.markLine(result.error.file, result.error.line);
  }
}

function stop(): void {
  if (preloadAbort !== null) {
    preloadAbort.abort();
    answerStall?.(false);
    return;
  }
  if (!isRunning()) return;
  requestStop();
  if (usesProcessing) stopProcessingSketch();
  // The wrapper rejects a pending input() but cannot remove the form it was shown in.
  clearPrompt();
}

const STATE_TEXT: Record<string, string> = {
  running: RUNNING_STATE_TEXT,
  finished: "Finished",
  stopped: "Stopped",
  error: "Stopped by an error",
};

function initRuntime(): void {
  skulptReady = typeof (globalThis as { Sk?: unknown }).Sk !== "undefined";
  if (!skulptReady) return;
  initSkulpt({
    output,
    turtleTarget: els.turtle,
    promptForInput: createInlinePrompt(els.promptHost),
    assets: (name) => assetLookup?.(name),
    startNotes: () => startNotesText,
    errorNote: (error) => imageFailureNote(imageMode, assetsUsedBy(lessonCode, assetRefs), error, failedImages),
    onState(state, outcome) {
      const text = STATE_TEXT[state] ?? state;
      setRunState(text);
      announce(text);
      post(state, undefined, outcome);
    },
  });
}

els.assetsModeToggle.addEventListener("click", () => {
  if (isRunning()) return;
  imageMode = !imageMode;
  renderAssets();
  announce(modeStateText(imageMode));
});
els.run.addEventListener("click", () => void run());
els.stop.addEventListener("click", stop);
els.assetsStallContinue.addEventListener("click", () => answerStall?.(true));
els.assetsStallSkip.addEventListener("click", () => answerStall?.(false));

window.addEventListener("message", (event: MessageEvent) => {
  // Opaque origin: event.origin is not comparable to anything known. Accept only
  // messages whose source is the embedding parent window, then check the shape.
  if (window.parent === window || event.source !== window.parent) return;
  const cmd = parseHostCommand(event.data);
  if (cmd === null) return;
  switch (cmd.type) {
    case "load":
      loadFragmentText(cmd.fragment);
      break;
    case "run":
      void run();
      break;
    case "stop":
      stop();
      break;
    case "tilt": {
      // The same path as typing in the field: the value shows in the field and the emulator reads it.
      const field = document.getElementById("imu-yaw") as HTMLInputElement | null;
      if (field !== null) {
        field.value = String(cmd.yaw);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      break;
    }
  }
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

wireSenseControls();
registerStockEngine();
initRuntime();
// The standalone page (scripts/build-standalone.ts) holds its lesson in this block. The Runner
// page has no such block. The template holds a placeholder that does not start with the fragment's
// version character, so it is never read as a lesson (and its text is not repeated in this script).
const embeddedFragment = document.getElementById("afterclass-standalone-fragment")?.textContent?.trim() ?? "";
if (location.hash.length > 1) {
  loadFragmentText(location.hash);
} else if (embeddedFragment.startsWith("1")) {
  loadFragmentText(embeddedFragment);
} else {
  els.waiting.hidden = false;
  els.lesson.hidden = true;
  els.damaged.hidden = true;
  announce("Waiting for a lesson.");
  post("ready");
}
