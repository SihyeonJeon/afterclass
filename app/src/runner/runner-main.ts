/**
 * Runner page entry (runner.html). Runs in a sandboxed iframe (allow-scripts only,
 * opaque origin) or as a standalone page opened from a replacement link.
 *
 * Lesson data comes only from location.hash or a `load` message from the host page.
 * No network request is made for lesson data. All values reach the DOM as text.
 */

import { decodeFragment, type FragmentPayload } from "../../../core/src/fragment";
import {
  assetsNote,
  classifyFidelity,
  missingModulesNote,
  missingSkulptModules,
  scanImports,
  type FidelityNote,
} from "../../../core/src/fidelity";
import { build as buildWaybackUrl } from "../../../core/src/wayback-url";
import { createEditor } from "./editor";
import {
  createInlinePrompt,
  createTextOutput,
  initSkulpt,
  isRunning,
  requestStop,
  runProgram,
} from "./skulpt-wrapper";
import { assetNamesForNote, chooseMainFile, formatCaptureTimestamp } from "./runner-model";
import { makeStatus, parseHostCommand, type RunnerState } from "./messages";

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
  promptHost: must("prompt-host"),
  turtle: must("turtle"),
  provenance: must("provenance"),
  provText: must("prov-text"),
  provLink: must<HTMLAnchorElement>("prov-link"),
  provUrl: must("prov-url"),
  fidelity: must("fidelity-note"),
  imports: must("imports-note"),
  assets: must("assets-note"),
  live: must("live"),
};

const editor = createEditor({});
els.editorHost.append(editor.element);
const output = createTextOutput(els.output);

let fidelity: FidelityNote | null = null;
let mainFile: string | null = null;
let skulptReady = false;

// ---------------------------------------------------------------------------
// Messaging with the host page
// ---------------------------------------------------------------------------

function post(state: RunnerState, detail?: string): void {
  if (window.parent === window) return;
  // The host origin is unknown to an opaque-origin frame, so the target is "*".
  // Status messages carry no lesson content beyond a short error line.
  window.parent.postMessage(makeStatus(state, detail), "*");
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
  const date = formatCaptureTimestamp(p.captureTimestamp);
  const when = date ?? (p.captureTimestamp !== "" ? p.captureTimestamp : "date not recorded");
  els.provText.textContent = `This is an archived copy by its original author. Captured by the Internet Archive on ${when}.`;
  let url: string | null = null;
  try {
    url = buildWaybackUrl(p.captureTimestamp, p.originalUrl);
  } catch {
    url = null;
  }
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
    els.provUrl.textContent = "The capture address is not valid, so no Wayback link is shown.";
    els.provUrl.hidden = false;
  }
}

function loadPayload(p: FragmentPayload): void {
  els.damaged.hidden = true;
  els.waiting.hidden = true;
  els.lesson.hidden = false;
  els.output.textContent = "";
  els.promptHost.replaceChildren();
  els.turtle.replaceChildren();
  setRunState("Not running");

  const title = p.name !== "" ? p.name : "Untitled lesson";
  els.lessonTitle.textContent = title;
  document.title = `${title} (archived copy)`;

  fidelity = classifyFidelity(p.language);
  mainFile = chooseMainFile(p.files);
  editor.setFiles(p.files);
  editor.setReadOnly(!fidelity.runOffered);

  els.fidelity.textContent = fidelity.text;
  const missing = missingSkulptModules(p.files.flatMap((f) => scanImports(f.content)));
  els.imports.textContent = fidelity.runOffered ? missingModulesNote(missing) : "";
  els.imports.hidden = els.imports.textContent === "";
  els.assets.textContent = assetsNote(assetNamesForNote(p.assetNames, p.assetsOmitted));
  els.assets.hidden = els.assets.textContent === "";

  renderProvenance(p);

  const canRun = fidelity.runOffered && skulptReady && mainFile !== null;
  els.run.hidden = !fidelity.runOffered;
  els.stop.hidden = !fidelity.runOffered;
  els.runState.hidden = !fidelity.runOffered;
  els.run.disabled = !canRun;
  els.stop.disabled = true;
  if (fidelity.runOffered && !skulptReady) {
    setRunState("The Python runtime did not load, so this lesson cannot run.");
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

async function run(): Promise<void> {
  if (isRunning() || !fidelity?.runOffered || !skulptReady || mainFile === null) return;
  editor.clearMarks();
  els.turtle.replaceChildren();
  clearPrompt();
  els.run.disabled = true;
  els.stop.disabled = false;
  const files = editor.getFiles();
  const result = await runProgram(files, mainFile);
  clearPrompt();
  els.run.disabled = false;
  els.stop.disabled = true;
  if (result.status === "error" && result.error.file !== null && result.error.line !== null) {
    editor.markLine(result.error.file, result.error.line);
  }
}

function stop(): void {
  if (!isRunning()) return;
  requestStop();
  // The wrapper rejects a pending input() but cannot remove the form it was shown in.
  clearPrompt();
}

const STATE_TEXT: Record<string, string> = {
  running: "Running",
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
    onState(state) {
      const text = STATE_TEXT[state] ?? state;
      setRunState(text);
      announce(text);
      post(state);
    },
  });
}

els.run.addEventListener("click", () => void run());
els.stop.addEventListener("click", stop);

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
  }
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

initRuntime();
if (location.hash.length > 1) {
  loadFragmentText(location.hash);
} else {
  els.waiting.hidden = false;
  els.lesson.hidden = true;
  els.damaged.hidden = true;
  announce("Waiting for a lesson.");
  post("ready");
}
