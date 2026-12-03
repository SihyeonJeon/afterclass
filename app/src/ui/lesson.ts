/**
 * Lesson workflow panels (one per selected recoverable reference).
 *
 * Flow per reference: show the capture link and the active adapter, get the capture
 * text (Proxy fetch, or the visitor pastes or drops it for the Manual adapter), hand
 * it to extractLesson, then on success mount the sandboxed runner with the same
 * fragment the Replacement_URL will carry. Capture text is never kept: it is passed
 * to the extractor and the paste area is cleared. All text reaches the DOM through
 * textContent; no innerHTML.
 */

import type { CaptureAdapter, CaptureFetchError } from "../../../core/src/adapter";
import { DEMO_NOTICE } from "../../../core/src/demo";
import { extractLesson } from "../../../core/src/extract";
import {
  FIXTURE_CAVEAT,
  assetAvailability,
  assetsNote,
  cannotRunMessage,
  classifyFidelity,
  classifyLessonFidelity,
  ENGINE_LABEL,
  type LessonFidelity,
} from "../../../core/src/fidelity";
import { encodeFragment, FRAGMENT_LENGTH_LIMIT, type FragmentPayload } from "../../../core/src/fragment";
import type {
  ExtractionError,
  ExtractionErrorKind,
  IndexEntry,
  Lesson,
  LookupResult,
} from "../../../core/src/types";
import { build as buildCaptureUrl } from "../../../core/src/wayback-url";
import { attachManualInput, type ManualInputError } from "../adapters/manual";
import { proxyAdapterFromConfig } from "../adapters/proxy";
import { PROXY_URL } from "../config";
import { createRunnerHost, type RunnerHost } from "../runner/host";
import { MAX_MESSAGE_FRAGMENT_LENGTH, type RunnerState } from "../runner/messages";
import { assetNamesForNote, formatCaptureTimestamp } from "../runner/runner-model";
import { type BatchState, referenceKey } from "./batch-state";
import { announce } from "./live-region";
import { MANUAL_STAGE_WORDS, createStageList, type StageState } from "./stages";
import { createReplacementPanel } from "./replacement";
import { describeType } from "./results";

/* ---------- pure helpers (unit tested) ---------- */

/** One plain sentence for each extraction error kind (Req 4.8). */
export function describeExtractionError(error: ExtractionError): string {
  const kind: ExtractionErrorKind = error.kind;
  switch (kind) {
    case "no-lesson-object":
      return (
        "No lesson was found in that text (error: no lesson object). " +
        "This usually means the page is Wayback's own \"page not available\" page. " +
        "Open the capture link above exactly as given, including everything after the question mark, and copy that page."
      );
    case "malformed-json":
      return "The lesson data in that text could not be read because it is not valid JSON (error: malformed JSON). The copy may have been changed when it was saved.";
    case "invalid-shape": {
      const where = error.field !== undefined ? ` The problem is with the field "${error.field}".` : "";
      return `The lesson data was found, but it does not have the expected shape (error: invalid shape).${where}`;
    }
    case "truncated-input":
      return "The text stops before the lesson data ends (error: truncated input). The copy was probably cut short. Copy the whole page source and try again.";
  }
}

/** One plain sentence for a failed Proxy_Adapter request (Req 3.8). */
export function describeFetchError(error: CaptureFetchError): string {
  switch (error.kind) {
    case "timeout":
      return "The proxy did not answer in time.";
    case "not-found":
      return "The archive has no copy at that address.";
    case "proxy-rejected":
      return "The proxy refused the request.";
    case "network-error":
      return "The proxy could not be reached.";
  }
}

/** One plain sentence for a refused manual input (too large, empty, unreadable). */
export function describeManualError(error: ManualInputError): string {
  return error.message;
}

export interface Provenance {
  /** Capture date as text, or "capture date unknown". */
  captureDate: string;
  /** Wayback capture URL, or undefined when it cannot be built. */
  captureUrl?: string;
  statement: string;
  lastUpdated?: string;
  /** Empty string when the lesson has no assets. */
  assets: string;
}

export const ARCHIVED_STATEMENT = "archived copy by its original author";

export function buildProvenance(entry: IndexEntry, lesson: Pick<Lesson, "lastUpdated" | "assetNames">): Provenance {
  const formatted = formatCaptureTimestamp(entry.newestCaptureTimestamp);
  let captureUrl: string | undefined;
  try {
    captureUrl = buildCaptureUrl(entry.newestCaptureTimestamp, entry.originalUrl);
  } catch {
    captureUrl = undefined;
  }
  const p: Provenance = {
    captureDate: formatted ?? "capture date unknown",
    statement: ARCHIVED_STATEMENT,
    assets: assetsNote(assetNamesForNote(lesson.assetNames, undefined)),
  };
  if (captureUrl !== undefined) p.captureUrl = captureUrl;
  if (lesson.lastUpdated !== undefined && lesson.lastUpdated !== "") p.lastUpdated = lesson.lastUpdated;
  return p;
}

function noteList(doc: Document, notes: readonly string[]): HTMLElement {
  const ul = doc.createElement("ul");
  ul.className = "fidelity-notes";
  for (const n of notes) {
    const li = doc.createElement("li");
    li.textContent = n;
    ul.append(li);
  }
  return ul;
}

/** Class line, notes and caveat for a lesson. Plain text only. */
export function fidelityElements(doc: Document, v: LessonFidelity, typeText: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  const head = doc.createElement("p");
  head.className = "fidelity-note";
  head.textContent =
    v.fidelityClass === "cannot run here"
      ? `Fidelity class: ${v.fidelityClass}. ${cannotRunMessage(v)}`
      : `Fidelity class: ${v.fidelityClass}. Python engine: ${ENGINE_LABEL[v.engine]}.`;
  out.push(head);
  if (v.notes.length > 0) out.push(noteList(doc, v.notes));
  const caveat = doc.createElement("p");
  caveat.className = "hint";
  caveat.textContent = v.fidelityClass === "cannot run here" ? typeText : `${typeText} ${FIXTURE_CAVEAT}`;
  out.push(caveat);
  return out;
}

/** The lesson's files as read-only text. */
export function readOnlyFiles(doc: Document, lesson: Pick<Lesson, "files">): HTMLElement {
  const box = doc.createElement("section");
  box.className = "readonly-files";
  const h = doc.createElement("h4");
  h.textContent = "Files (read-only text)";
  box.append(h);
  for (const f of lesson.files) {
    const label = doc.createElement("p");
    label.className = "mono";
    label.textContent = f.name;
    const pre = doc.createElement("pre");
    pre.className = "mono readonly-file";
    pre.tabIndex = 0;
    pre.textContent = f.content;
    box.append(label, pre);
  }
  return box;
}

export function payloadFromLesson(entry: IndexEntry, lesson: Lesson, demo = false): FragmentPayload {
  const payload: FragmentPayload = {
    files: lesson.files,
    name: lesson.name,
    language: lesson.language,
    captureTimestamp: entry.newestCaptureTimestamp,
    originalUrl: entry.originalUrl,
  };
  if (lesson.lastUpdated !== undefined) payload.lastUpdated = lesson.lastUpdated;
  if (lesson.assetNames.length > 0) payload.assetNames = lesson.assetNames;
  // Asset addresses are carried so the Runner can offer archived images on opt-in (Req 19).
  // The image mode itself starts off; the replacement panel lets the teacher record a choice.
  const refs = lesson.assetReferences.filter((r) => r.url !== "");
  if (refs.length > 0) payload.assetReferences = refs;
  if (demo) payload.demo = true;
  return payload;
}

export type RunnerAvailability =
  | { show: true; withinLimit: boolean; length: number }
  | { show: false; length: number };

/**
 * The runner shows the lesson whenever the host can post the fragment to it. The
 * `load` message accepts up to MAX_MESSAGE_FRAGMENT_LENGTH, well above the
 * Replacement_URL limit, so an over-limit lesson still runs here; only the
 * replacement link is unavailable (the replacement panel reports that).
 */
export function runnerAvailability(fragment: string): RunnerAvailability {
  const length = fragment.length + 1; // the host sends "#" + fragment
  if (length > MAX_MESSAGE_FRAGMENT_LENGTH) return { show: false, length: fragment.length };
  return { show: true, withinLimit: fragment.length <= FRAGMENT_LENGTH_LIMIT, length: fragment.length };
}

/* ---------- DOM ---------- */

/** The stages of the demonstration that the workspace reports (the first two belong to the page). */
export type DemoStageId = "capture" | "extract" | "run" | "link";

export interface DemoHooks {
  /** Called when a stage of the demonstration changes. */
  onStage(id: DemoStageId, state: StageState, detail?: string): void;
}

export interface LessonWorkspaceOptions {
  mount: HTMLElement;
  state: BatchState;
  /** Defaults to the proxy configured at build time, if any. */
  proxy?: CaptureAdapter | undefined;
  /**
   * Demonstration mode (Req 30): the capture comes from `proxy` (the bundled adapter), the lesson
   * runs without a click, the demonstration notice replaces the archive provenance, and each stage
   * is reported. The demonstration never offers the manual steps or an archive link.
   */
  demo?: DemoHooks;
}

export interface LessonWorkspace {
  select(result: LookupResult): void;
  /** Removes every panel. Called when a new lookup replaces the batch. */
  reset(): void;
}

interface Panel {
  root: HTMLElement;
  heading: HTMLElement;
  destroy(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (className !== undefined) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function addRow(list: HTMLElement, label: string, value: string | HTMLElement): void {
  const doc = list.ownerDocument;
  const dt = el(doc, "dt", undefined, label);
  const dd = el(doc, "dd");
  if (typeof value === "string") dd.textContent = value;
  else dd.append(value);
  list.append(dt, dd);
}

export function createLessonWorkspace(options: LessonWorkspaceOptions): LessonWorkspace {
  const { mount, state } = options;
  const demo = options.demo;
  const doc = mount.ownerDocument;
  const proxy = "proxy" in options ? options.proxy : proxyAdapterFromConfig(PROXY_URL);
  const panels = new Map<string, Panel>();
  const body = el(doc, "div");
  mount.append(body);

  function createPanel(result: LookupResult, entry: IndexEntry): Panel {
    const key = referenceKey(result.reference);
    const ref = result.reference;
    let disposed = false;
    let runnerHost: RunnerHost | null = null;
    let detachInput: (() => void) | null = null;
    let fetchToken = 0;

    const root = el(doc, "article", "panel lesson-panel");
    const headingId = `lesson-heading-${key.replace(/[^a-z0-9]/gi, "-")}`;
    root.setAttribute("aria-labelledby", headingId);
    const heading = el(
      doc,
      "h3",
      undefined,
      demo !== undefined ? "Demonstration lesson (written for this project)" : `Lesson ${ref.trinketId} (${describeType(ref)})`,
    );
    heading.id = headingId;
    heading.tabIndex = -1;

    const closeBtn = el(doc, "button", undefined, "Close this lesson");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", `Close lesson ${ref.trinketId}`);

    // Capture link and adapter
    const captureBox = el(doc, "div");
    let captureUrl: string | undefined;
    try {
      captureUrl = buildCaptureUrl(entry.newestCaptureTimestamp, entry.originalUrl);
    } catch {
      captureUrl = undefined;
    }
    const linkPara = el(doc, "p");
    if (demo !== undefined) {
      linkPara.hidden = true; // the notice is shown once, under "Where this came from"
    } else if (captureUrl !== undefined) {
      const a = el(doc, "a", undefined, "Open the archived capture on web.archive.org");
      a.href = captureUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      linkPara.append(a, doc.createTextNode(" (opens in a new tab). Address: "), el(doc, "span", "mono", captureUrl));
      const markOpened = (): void => {
        if (manualStages.views().find((v) => v.id === "open")?.state === "waiting") manualStages.set("open", "done", "You opened the capture link.");
      };
      a.addEventListener("click", markOpened);
      a.addEventListener("auxclick", markOpened);
    } else {
      linkPara.textContent = "The capture address could not be built from the index entry.";
    }
    const adapterLine = el(doc, "p", "hint");
    adapterLine.id = `${headingId}-adapter`;
    const adapterStatus = el(doc, "p");
    adapterStatus.setAttribute("role", "status");
    captureBox.append(linkPara, adapterLine, adapterStatus);

    // Manual steps and input
    const manual = el(doc, "div");
    const manualStages = createStageList(
      doc,
      [
        { id: "open", label: "Open the capture. Use the link above; it opens in a new tab." },
        {
          id: "copy",
          label: "In that tab, copy the page source: choose view source, then select all and copy. This step is yours; this page cannot see the other tab.",
        },
        { id: "paste", label: "Paste it into the box below, or drop the saved file on the box. Files over 5 MB are refused." },
      ],
      { words: MANUAL_STAGE_WORDS, className: "stages manual-steps" },
    );
    const stepsNote = el(doc, "p", "hint", "Step 2 is marked done when the text arrives in the box.");
    const steps = el(doc, "div");
    steps.append(manualStages.element, stepsNote);
    const dropZone = el(doc, "div", "drop-zone");
    const inputId = `${headingId}-input`;
    const label = el(doc, "label", undefined, "Capture page source (paste here, or drop a file on this box)");
    label.setAttribute("for", inputId);
    const area = el(doc, "textarea");
    area.id = inputId;
    area.rows = 5;
    area.spellcheck = false;
    dropZone.append(label, area);
    const manualMessage = el(doc, "p");
    manualMessage.setAttribute("role", "status");
    const proxyRetry = el(doc, "button", undefined, "Try the proxy again");
    proxyRetry.type = "button";
    proxyRetry.hidden = true;
    manual.append(steps, dropZone, manualMessage, proxyRetry);

    // Result area
    const resultBox = el(doc, "div");

    root.append(heading, closeBtn, captureBox, manual, resultBox);

    function setAdapterLine(kind: "manual" | "proxy" | "bundled", note?: string): void {
      const base =
        kind === "bundled"
          ? "Capture source: the demonstration capture that ships with this page (no network request)."
          : kind === "proxy"
            ? "Capture source: Proxy (fetched for you through the configured proxy)."
            : "Capture source: Manual (you bring the page source from the capture link).";
      adapterLine.textContent = note !== undefined ? `${base} ${note}` : base;
    }

    function showManual(visible: boolean): void {
      manual.hidden = !visible;
    }

    function handleError(message: string): void {
      manualMessage.textContent = message;
      announce(message);
    }

    function showFailure(error: ExtractionError): void {
      const text = describeExtractionError(error);
      resultBox.replaceChildren();
      const p = el(doc, "p", undefined, `${text} Paste or drop another capture to try again.`);
      p.setAttribute("role", "alert");
      resultBox.append(p);
      showManual(true);
      area.value = "";
      area.focus();
      state.markFailed(key, error);
      state.setReplacementUrl(key, undefined);
      if (demo !== undefined) demo.onStage("extract", "failed", text);
      else manualStages.set("paste", "failed", "No lesson was read from that text.");
    }

    function showRecovered(lesson: Lesson): void {
      const payload = payloadFromLesson(entry, lesson, demo !== undefined);
      const fragment = encodeFragment(payload);
      state.markRecovered(key, payload, fragment);
      showManual(false);
      manualMessage.textContent = "";
      area.value = ""; // capture text is not kept
      resultBox.replaceChildren();

      const fileCount = `${lesson.files.length} ${lesson.files.length === 1 ? "file" : "files"}`;
      const title = el(doc, "p", undefined, `Lesson found: ${lesson.name !== "" ? lesson.name : "(untitled)"}. ${fileCount}.`);
      title.setAttribute("role", "status");
      resultBox.append(title);
      if (demo !== undefined) demo.onStage("extract", "done", `Lesson read from the capture: ${fileCount}.`);
      else manualStages.set("paste", "done", `Lesson read from the text: ${fileCount}.`);

      const typeNote = classifyFidelity(entry.type);
      const verdict = classifyLessonFidelity(lesson, { type: entry.type });
      resultBox.append(...fidelityElements(doc, verdict, typeNote.text));

      const avail = runnerAvailability(fragment);
      if (!verdict.runOffered) {
        // Cannot run here: the files as read-only text, no Run control, no runner frame.
        resultBox.append(readOnlyFiles(doc, lesson));
      } else if (avail.show) {
        const runnerMount = el(doc, "div", "runner-mount frame");
        runnerMount.dataset.state = "dead";
        const runnerStatus = el(doc, "p", "hint");
        runnerStatus.setAttribute("role", "status");
        resultBox.append(runnerMount, runnerStatus);
        runnerHost?.destroy();
        runnerHost = createRunnerHost({
          container: runnerMount,
          title: demo !== undefined ? "Demonstration lesson (written for this project)" : `Lesson ${ref.trinketId} (archived copy)`,
          onState: (s: RunnerState, detail?: string) => {
            runnerStatus.textContent = detail !== undefined && detail !== "" ? `Runner: ${s}. ${detail}` : `Runner: ${s}.`;
            // The frame is dead until the lesson has been handed to the Runner, then lit (Req 30.9).
            if (s === "loaded" || s === "running" || s === "finished") runnerMount.dataset.state = "lit";
            if (demo !== undefined) {
              if (s === "loaded") {
                demo.onStage("run", "working", "The lesson is loaded. Running it now.");
                runnerHost?.run();
              } else if (s === "running") demo.onStage("run", "working", "Running.");
              else if (s === "finished") demo.onStage("run", "done", "The drawing is finished.");
              else if (s === "error") demo.onStage("run", "failed", detail ?? "The program stopped with an error.");
              else if (s === "damaged") demo.onStage("run", "failed", "The runner could not read the lesson.");
            }
          },
        });
        runnerHost.load(fragment);
      } else {
        if (demo !== undefined) demo.onStage("run", "failed", "The lesson is too large to show in the runner.");
        resultBox.append(
          el(
            doc,
            "p",
            undefined,
            `This lesson is too large to show in the runner (${avail.length} characters encoded). No replacement link is available for it.`,
          ),
        );
      }

      const replacement = createReplacementPanel(doc, {
        payload,
        fragment,
        key,
        state,
        idPrefix: `${headingId}-replacement`,
      });
      resultBox.append(replacement);
      if (demo !== undefined) {
        const url = state.get(key)?.replacementUrl;
        if (url !== undefined) demo.onStage("link", "done", "The replacement link and iframe snippet are below.");
        else demo.onStage("link", "failed", "The lesson is over the link length limit.");
      }

      // Provenance panel
      if (demo !== undefined) {
        const demoBox = el(doc, "section", "provenance");
        demoBox.append(el(doc, "h4", undefined, "Where this came from"), el(doc, "p", "demo-notice", DEMO_NOTICE));
        resultBox.append(demoBox);
        announce("Demonstration finished loading.");
        return;
      }
      const prov = buildProvenance(entry, lesson);
      const provBox = el(doc, "section", "provenance");
      const provHeadingId = `${headingId}-prov`;
      provBox.setAttribute("aria-labelledby", provHeadingId);
      const provHeading = el(doc, "h4", undefined, "Where this came from");
      provHeading.id = provHeadingId;
      const dl = el(doc, "dl");
      addRow(dl, "Source", prov.statement);
      addRow(dl, "Capture date", prov.captureDate);
      if (prov.captureUrl !== undefined) {
        const a = el(doc, "a", undefined, "View the capture on web.archive.org");
        a.href = prov.captureUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        addRow(dl, "Archive link", a);
        addRow(dl, "Address", el(doc, "span", "mono", prov.captureUrl));
      }
      if (prov.lastUpdated !== undefined) addRow(dl, "Last updated", prov.lastUpdated);
      provBox.append(provHeading, dl);
      if (prov.assets !== "") {
        provBox.append(el(doc, "p", "assets-note", prov.assets));
        // Availability comes from index data already loaded; no request is made to find out.
        const list = el(doc, "ul", "assets-list");
        for (const r of lesson.assetReferences) {
          list.append(
            el(doc, "li", undefined, `${r.name !== "" ? r.name : "(unnamed asset)"}: ${assetAvailability(r.url, null)}`),
          );
        }
        provBox.append(list);
        provBox.append(
          el(
            doc,
            "p",
            "hint",
            "Archived image mode is off. The Runner starts with it off and asks web.archive.org for nothing until a visitor turns it on there.",
          ),
        );
      }
      resultBox.append(provBox);

      const another = el(doc, "button", undefined, "Use a different capture");
      another.type = "button";
      another.addEventListener("click", () => {
        runnerHost?.destroy();
        runnerHost = null;
        resultBox.replaceChildren();
        showManual(true);
        area.focus();
      });
      resultBox.append(another);

      announce(`Lesson ${ref.trinketId} loaded.`);
    }

    function handleText(text: string, note?: string, viaAdapter = false): void {
      manualMessage.textContent = note ?? "";
      if (demo === undefined && !viaAdapter) {
        // The text arrived, so the visitor did open the capture and copy it.
        if (manualStages.views().find((v) => v.id === "open")?.state !== "done") manualStages.set("open", "done", "The text came from the capture.");
        manualStages.set("copy", "done", "Text received.");
      }
      const extraction = extractLesson(text);
      if (extraction.ok) showRecovered(extraction.lesson);
      else showFailure(extraction.error);
    }

    detachInput = attachManualInput(area, dropZone, {
      onText: handleText,
      onError: (e) => handleError(describeManualError(e)),
    });

    function startManual(note?: string): void {
      setAdapterLine("manual", note);
      showManual(true);
      proxyRetry.hidden = proxy === undefined;
      state.markAwaitingCapture(key);
    }

    async function startProxy(): Promise<void> {
      if (proxy === undefined) return startManual();
      const token = ++fetchToken;
      setAdapterLine(demo !== undefined ? "bundled" : "proxy");
      showManual(false);
      adapterStatus.textContent =
        demo !== undefined ? "Reading the bundled demonstration capture..." : "Fetching the capture through the proxy...";
      demo?.onStage("capture", "working", "Reading the capture page that ships with this site.");
      state.markAwaitingCapture(key);
      const r = await proxy.fetchCapture(entry);
      if (disposed || token !== fetchToken) return;
      adapterStatus.textContent = "";
      if (r.ok) {
        demo?.onStage("capture", "done", "Capture page read from this site. No request went to the archive.");
        handleText(r.text, undefined, true);
        return;
      }
      if (demo !== undefined) {
        const why = `The bundled capture could not be read (${r.error.message}).`;
        demo.onStage("capture", "failed", why);
        adapterStatus.textContent = why;
        announce(why);
        return;
      }
      const msg = `${describeFetchError(r.error)} (${r.error.message}) Switched to the Manual source: use the steps below instead.`;
      startManual("The proxy failed, so the Manual source is active.");
      adapterStatus.textContent = msg;
      announce(msg);
    }

    proxyRetry.addEventListener("click", () => {
      resultBox.replaceChildren();
      void startProxy();
    });
    closeBtn.addEventListener("click", () => {
      destroy();
      panels.delete(key);
      announce(`Closed lesson ${ref.trinketId}.`);
      if (panels.size === 0) mount.hidden = true;
    });

    function destroy(): void {
      disposed = true;
      fetchToken++;
      detachInput?.();
      runnerHost?.destroy();
      runnerHost = null;
      area.value = "";
      root.remove();
    }

    if (demo !== undefined) closeBtn.hidden = true;
    if (proxy !== undefined) void startProxy();
    else startManual();

    return { root, heading, destroy };
  }

  return {
    select(result) {
      if (result.status !== "recoverable" || result.entry === undefined) return;
      const key = referenceKey(result.reference);
      const existing = panels.get(key);
      mount.hidden = false;
      if (existing !== undefined) {
        existing.heading.focus();
        return;
      }
      const panel = createPanel(result, result.entry);
      panels.set(key, panel);
      body.append(panel.root);
      panel.heading.focus();
      announce(`Opened lesson ${result.reference.trinketId}.`);
    },
    reset() {
      for (const p of panels.values()) p.destroy();
      panels.clear();
      mount.hidden = true;
    },
  };
}
