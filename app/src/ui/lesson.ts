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
import type { IdentityState } from "../../../core/src/batch";
import { bookmarkletUrl } from "../../../core/src/handoff";
import { PRODUCT_NAME } from "../../../core/src/product";
import {
  TOOLBAR_NOTE,
  describeDiagnosis,
  detectPlatform,
  diagnoseInput,
  hasToolbar,
  manualSteps,
  type ManualSteps,
  type Platform,
} from "../../../core/src/capture-input";
import { decodeSavedPage, type Container } from "../../../core/src/saved-page";
import { describeRecovery, describeStrip } from "../../../core/src/recovery-facts";
import { renderHowItCameBack, renderStrip } from "./how-it-came-back";
import { extractLesson } from "../../../core/src/extract";
import { checkIdentity, describePageIdentity, pageOwnId, type IdentityVerdict } from "../../../core/src/identity";
import {
  FIXTURE_CAVEAT,
  assetAvailability,
  assetsNote,
  cannotRunMessage,
  classifyFidelity,
  classifyLessonFidelity,
  ENGINE_LABEL,
  typeTextFor,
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
import { runnerPageFor } from "../../../core/src/type-support";
import { buildLessonZip, downloadBlob, downloadName } from "./long-lesson";
import { attachFileChooser, attachManualInput, type ManualInputError } from "../adapters/manual";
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
        "This can mean the page is Wayback's own \"page not available\" page. " +
        "Open the capture link above exactly as given, including everything after the question mark, and copy that page."
      );
    case "malformed-json":
      return "The lesson data in that text couldn't be read because it isn't valid JSON (error: malformed JSON). The copy may have been changed when it was saved.";
    case "invalid-shape": {
      const where = error.field !== undefined ? ` The problem is with the field "${error.field}".` : "";
      return `The lesson data was found, but it doesn't have the expected shape (error: invalid shape).${where}`;
    }
    case "truncated-input":
      return "The text stops before the lesson data ends (error: truncated input). The copy was probably cut short. Copy the whole page source and try again.";
  }
}

/** What a page that is for another lesson is told (Req 35.3). */
export function describeMismatch(selectedId: string, verdict: Extract<IdentityVerdict, { kind: "mismatch" }>, page: Pick<Lesson, "shortCode" | "objectId">): string {
  return (
    `This page is for another lesson: ${describePageIdentity(page)}. You selected ${selectedId}, so this page wasn't used for it. ` +
    "Nothing was run and no replacement link was made for the selected embed."
  );
}

/** What a page without a usable identity is told (Req 35.5). */
export function describeUnmatched(selectedId: string, page: Pick<Lesson, "shortCode" | "objectId">): string {
  const has = describePageIdentity(page);
  const key = selectedId.length === 24 ? "id" : "shortCode";
  return (
    `This page couldn't be matched to ${selectedId}: it has no ${key} to compare${has !== "" ? ` (it has ${has})` : ""}. ` +
    "It may be the right lesson or a different one. Use it only if you opened the capture link for this embed yourself."
  );
}

/** One plain sentence for a failed Proxy_Adapter request (Req 3.8). */
export function describeFetchError(error: CaptureFetchError): string {
  switch (error.kind) {
    case "timeout":
      return "The proxy didn't answer in time.";
    case "not-found":
      return "The archive has no copy at that address.";
    case "proxy-rejected":
      return "The proxy refused the request.";
    case "network-error":
      return "The proxy couldn't be reached.";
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
    v.fidelityClass === "can't run here"
      ? `Fidelity class: ${v.fidelityClass}. ${cannotRunMessage(v)}`
      : v.runner === "html"
        ? `Fidelity class: ${v.fidelityClass}. Runner: a sandboxed frame for web pages. Nothing is requested unless each request is allowed.`
        : `Fidelity class: ${v.fidelityClass}. Python engine: ${ENGINE_LABEL[v.engine]}.`;
  out.push(head);
  if (v.notes.length > 0) out.push(noteList(doc, v.notes));
  const caveat = doc.createElement("p");
  caveat.className = "hint";
  const once = typeTextFor(v, typeText);
  caveat.textContent = v.fidelityClass === "can't run here" ? once : `${once} ${FIXTURE_CAVEAT}`.trim();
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

/** The files of a lesson that is not run, as a zip with its provenance (Req 50.2). */
export function filesDownload(doc: Document, payload: FragmentPayload): HTMLElement {
  const row = doc.createElement("p");
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = "Download the lesson files (zip)";
  const status = doc.createElement("span");
  status.className = "hint";
  status.setAttribute("role", "status");
  button.addEventListener("click", () => {
    const name = downloadName(payload, "zip");
    downloadBlob(doc, buildLessonZip(payload) as BlobPart, "application/zip", name);
    status.textContent = ` Saved ${name}. It holds the files and a README.txt with the source of the lesson.`;
    announce(`Saved ${name}.`);
  });
  row.append(button, status);
  return row;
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
  /** The frame that shows "No signal" and in which the lesson runs (Req 36.1). */
  frame: HTMLElement;
  /** The place inside the frame where the Runner is mounted. */
  slot: HTMLElement;
  /** Called when a stage of the demonstration changes. */
  onStage(id: DemoStageId, state: StageState, detail?: string): void;
}

export interface LessonWorkspaceOptions {
  mount: HTMLElement;
  state: BatchState;
  /** The visitor's platform. Defaults to what `navigator` reports. Tests pass one. */
  platform?: Platform;
  /** Defaults to the proxy configured at build time, if any. */
  proxy?: CaptureAdapter | undefined;
  /**
   * Demonstration mode (Req 30): the capture comes from `proxy` (the bundled adapter), the lesson
   * runs without a click, the demonstration notice replaces the archive provenance, and each stage
   * is reported. The demonstration never offers the manual steps or an archive link.
   */
  demo?: DemoHooks;
  /**
   * A frame on the page, and the slot in it, where a lesson of this workspace runs instead of in
   * its own panel (the first screen's frame). Unlike `demo`, the lesson is a real recovery:
   * provenance, notices and the manual steps are the ordinary ones.
   */
  place?: {
    frame: HTMLElement;
    slot: HTMLElement;
    /** Where the one-line strip of the two stages goes, next to the frame. */
    strip?: HTMLElement;
    /** Called with the runner host of the lesson shown (and with null when it is put away). */
    onHost?(host: RunnerHost | null): void;
  };
  /**
   * Called when the visitor chooses to treat a page that is for another lesson as its own entry
   * (Req 35.4). The page (not its text) is passed. The host looks the page's ID up and, when it is
   * recoverable, opens it as an entry of the batch.
   */
  openOwnEntry?: (id: string, lesson: Lesson) => Promise<{ ok: true } | { ok: false; message: string }>;
}

export interface LessonWorkspace {
  /** `lesson` is a page already read (a page treated as its own entry, Req 35.4); it is checked and shown at once. */
  select(result: LookupResult, init?: { lesson?: Lesson }): void;
  /** Removes every panel. Called when a new lookup replaces the batch. */
  reset(): void;
}

interface Panel {
  root: HTMLElement;
  heading: HTMLElement;
  destroy(): void;
  /** Shows a page that was already read (identity check first). */
  handleLesson(lesson: Lesson): void;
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

/** This page's address without query or fragment: where the bookmark sends the capture. */
function appAddress(doc: Document): string {
  const loc = doc.defaultView?.location;
  return loc === undefined ? doc.baseURI : `${loc.origin}${loc.pathname}`;
}

/**
 * The optional desktop shortcut: a bookmark that reads the capture page on the archive's own
 * origin and opens this page with the text in the address. Offered below the two main routes.
 */
function bookmarkletDetails(doc: Document): HTMLElement {
  const details = el(doc, "details", "bookmarklet");
  details.append(el(doc, "summary", undefined, "Shortcut for a desktop browser: a bookmark that sends the page here"));
  details.append(
    el(
      doc,
      "p",
      undefined,
      `Add the bookmark once. After that, open the capture link above, and click the bookmark on that page. ${PRODUCT_NAME} opens in a new tab with the lesson already read, so nothing is copied or pasted.`,
    ),
  );
  let address: string;
  try {
    address = bookmarkletUrl(appAddress(doc));
  } catch {
    return details;
  }
  const status = el(doc, "p", "hint");
  status.setAttribute("role", "status");
  const link = el(doc, "a", "bookmarklet-link", `Send to ${PRODUCT_NAME}`);
  link.href = address;
  link.addEventListener("click", (ev) => {
    ev.preventDefault();
    status.textContent = "Drag this link to your bookmarks bar. Clicking it here does nothing.";
  });
  const copy = el(doc, "button", undefined, "Copy the bookmark address");
  let box: HTMLTextAreaElement | undefined;
  copy.type = "button";
  copy.addEventListener("click", () => {
    const clip = doc.defaultView?.navigator?.clipboard;
    const fallback = (): void => {
      if (box === undefined) {
        box = el(doc, "textarea");
        box.readOnly = true;
        box.rows = 3;
        box.value = address;
        box.setAttribute("aria-label", "Bookmark address");
        status.before(box);
      }
      box.select();
      status.textContent = "Select this text, copy it, make a new bookmark and paste it as the address.";
    };
    if (clip === undefined) return fallback();
    clip.writeText(address).then(
      () => {
        status.textContent = "Copied. Make a new bookmark and paste this as its address.";
      },
      fallback,
    );
  });
  const row = el(doc, "p");
  row.append(link, doc.createTextNode(" "), copy);
  details.append(
    row,
    status,
    el(
      doc,
      "p",
      "hint",
      "The bookmark holds no lesson text. It reads the page you click it on, compresses it, and opens this page with the text in the address. It works on the capture page whose address ends in id_, not on the archive's toolbar version. It needs a desktop browser and hasn't been tested on a phone. The paste and drop routes always work.",
    ),
  );
  return details;
}

export function createLessonWorkspace(options: LessonWorkspaceOptions): LessonWorkspace {
  const { mount, state } = options;
  const demo = options.demo;
  const place = options.place;
  const doc = mount.ownerDocument;
  const proxy = "proxy" in options ? options.proxy : proxyAdapterFromConfig(PROXY_URL);
  const panels = new Map<string, Panel>();
  const platform: Platform =
    options.platform ??
    detectPlatform(
      typeof navigator === "undefined"
        ? { userAgent: "" }
        : { userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints },
    );
  const steps: ManualSteps = manualSteps(platform);
  /** The steps as one sentence, for the messages about a wrong input. */
  const stepsSentence = `Steps: open the capture link above. ${steps.copyStep} ${steps.saveStep}`;
  const body = el(doc, "div");
  mount.append(body);

  function createPanel(result: LookupResult, entry: IndexEntry, lessonGiven = false): Panel {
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
      linkPara.textContent = "The capture address couldn't be built from the index entry.";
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
          label: `${steps.copyStep} This step is yours; this page can't see the other tab.`,
        },
        { id: "paste", label: "Paste it into the box below. Files over 5 MB are refused." },
      ],
      { words: MANUAL_STAGE_WORDS, className: "stages manual-steps" },
    );
    const stepsNote = el(doc, "p", "hint", "Step 2 is marked done when the text arrives in the box.");
    const platformNote = el(doc, "p", "hint", steps.platformLine);
    const alternative = el(doc, "p", "alternative", steps.saveStep);
    const phoneNote = el(doc, "p", "hint phone-note", steps.phoneNote ?? "");
    phoneNote.hidden = steps.phoneNote === undefined;
    const chooserId = `${headingId}-file`;
    const chooserLabel = el(doc, "label", undefined, "Choose a saved page (.html or .webarchive)");
    chooserLabel.setAttribute("for", chooserId);
    const chooser = el(doc, "input");
    chooser.type = "file";
    chooser.id = chooserId;
    chooser.accept = ".html,.htm,.webarchive,.mhtml,.mht,.txt,text/html,text/plain";
    const chooserRow = el(doc, "p", "file-chooser");
    chooserRow.append(chooserLabel, doc.createTextNode(" "), chooser);
    const steps2 = el(doc, "div");
    steps2.append(manualStages.element, stepsNote, platformNote, phoneNote, alternative, chooserRow);
    if (!platform.touch) steps2.append(bookmarkletDetails(doc));
    const dropZone = el(doc, "div", "drop-zone");
    const inputId = `${headingId}-input`;
    const label = el(doc, "label", undefined, "Capture page source (paste here, or drop a saved page or the link on this box)");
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
    manual.append(steps2, dropZone, manualMessage, proxyRetry);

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

    function showFailure(error: ExtractionError, message?: string): void {
      const text = message ?? describeExtractionError(error);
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

    function showRecovered(lesson: Lesson, identity: IdentityState): void {
      const payload = payloadFromLesson(entry, lesson, demo !== undefined);
      const fragment = encodeFragment(payload);
      state.markRecovered(key, payload, fragment, identity);
      showManual(false);
      manualMessage.textContent = "";
      area.value = ""; // capture text is not kept
      resultBox.replaceChildren();

      const fileCount = `${lesson.files.length} ${lesson.files.length === 1 ? "file" : "files"}`;
      const title = el(doc, "p", undefined, `Lesson found: ${lesson.name !== "" ? lesson.name : "(untitled)"}. ${fileCount}.`);
      title.setAttribute("role", "status");
      resultBox.append(title);
      if (readNote !== undefined) resultBox.append(el(doc, "p", "identity-note", readNote));
      if (identity === "unverified") {
        const note = el(doc, "p", "identity-note", `Identity not verified: this page had no ${ref.trinketId.length === 24 ? "id" : "shortCode"} to compare with ${ref.trinketId}. You chose to use it.`);
        resultBox.append(note);
      }
      if (demo !== undefined) demo.onStage("extract", "done", `Lesson read from the capture: ${fileCount}.`);
      else manualStages.set("paste", "done", `Lesson read from the text: ${fileCount}.`);

      const typeNote = classifyFidelity(entry.type);
      const verdict = classifyLessonFidelity(lesson, { type: entry.type });
      const prov0 = buildProvenance(entry, lesson);
      const recoveryInput = {
        type: entry.type,
        captureDate: prov0.captureDate,
        captureTimestamp: entry.newestCaptureTimestamp,
        captureAddress: prov0.captureUrl,
        files: lesson.files,
        fragmentLength: fragment.length,
        demo: demo !== undefined,
      };
      const card = renderHowItCameBack(doc, describeRecovery(recoveryInput), headingId);
      resultBox.append(card);
      if (place?.strip !== undefined && demo === undefined) {
        place.strip.replaceChildren(renderStrip(doc, describeStrip(recoveryInput), card));
        place.strip.hidden = false;
      }
      resultBox.append(...fidelityElements(doc, verdict, typeNote.text));

      const avail = runnerAvailability(fragment);
      if (!verdict.runOffered) {
        // Cannot run here: the files as read-only text, no Run control, no runner frame, and the files as a zip.
        resultBox.append(readOnlyFiles(doc, lesson), filesDownload(doc, payload));
      } else if (avail.show) {
        // The demonstration runs in the dead frame of the first screen; a real lesson gets its own frame.
        const placed = demo !== undefined ? { frame: demo.frame, slot: demo.slot } : place;
        const runnerMount = placed !== undefined ? placed.slot : el(doc, "div", "runner-mount frame");
        const frameEl = placed !== undefined ? placed.frame : runnerMount;
        frameEl.dataset.state = "dead";
        const runnerStatus = el(doc, "p", "hint");
        runnerStatus.setAttribute("role", "status");
        if (placed !== undefined) resultBox.append(runnerStatus);
        else {
          resultBox.append(runnerMount, runnerStatus);
          // Bring the new runner into view. The runner's editor used to do this as a side effect (scrollIntoView on
          // its first tab scrolled this page too); that side effect is gone, so the panel does it on purpose.
          const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
          runnerMount.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
        }
        runnerHost?.destroy();
        runnerHost = createRunnerHost({
          container: runnerMount,
          runnerUrl: runnerPageFor(payload.language),
          title: demo !== undefined ? "Demonstration lesson (written for this project)" : `Lesson ${ref.trinketId} (archived copy)`,
          onState: (s: RunnerState, detail?: string) => {
            runnerStatus.textContent = detail !== undefined && detail !== "" ? `Runner: ${s}. ${detail}` : `Runner: ${s}.`;
            // The frame is dead until the lesson has been handed to the Runner, then lit (Req 30.9).
            if (s === "loaded" || s === "running" || s === "finished") frameEl.dataset.state = "lit";
            if (demo === undefined && place !== undefined && s === "loaded") runnerHost?.run();
            if (demo !== undefined) {
              if (s === "loaded") {
                demo.onStage("run", "working", "The lesson is loaded. Running it now.");
                runnerHost?.run();
              } else if (s === "running") demo.onStage("run", "working", "Running.");
              else if (s === "finished") demo.onStage("run", "done", "The drawing is finished.");
              else if (s === "error") demo.onStage("run", "failed", detail ?? "The program stopped with an error.");
              else if (s === "damaged") demo.onStage("run", "failed", "The runner couldn't read the lesson.");
            }
          },
        });
        runnerHost.load(fragment);
        if (demo === undefined) place?.onHost?.(runnerHost);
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
      addRow(
        dl,
        "Identity check",
        identity === "matched"
          ? `The page's ${ref.trinketId.length === 24 ? "id" : "shortCode"} equals ${ref.trinketId}.`
          : "Not verified. You chose to use a page that couldn't be matched to this embed.",
      );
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

    /** A note about how the page was read (the archive's toolbar version), shown with the lesson. */
    let readNote: string | undefined;

    /** A page read from text, waiting for the visitor's choice (Req 35). Never kept after the choice. */
    let pending: Lesson | null = null;

    function showIdentityNotice(lesson: Lesson, verdict: IdentityVerdict): void {
      pending = lesson;
      resultBox.replaceChildren();
      area.value = "";
      showManual(true);
      state.markAwaitingCapture(key);
      state.setReplacementUrl(key, undefined);
      const box = el(doc, "div", "identity-notice panel");
      const msg = el(
        doc,
        "p",
        undefined,
        verdict.kind === "mismatch" ? describeMismatch(ref.trinketId, verdict, lesson) : describeUnmatched(ref.trinketId, lesson),
      );
      msg.setAttribute("role", "alert");
      box.append(msg);
      const buttons = el(doc, "p");
      if (verdict.kind === "mismatch") {
        const ownId = pageOwnId(lesson);
        if (ownId !== undefined && options.openOwnEntry !== undefined) {
          const own = el(doc, "button", undefined, `Treat it as its own entry (${ownId})`);
          own.type = "button";
          own.addEventListener("click", () => {
            own.disabled = true;
            const page = pending;
            if (page === null) return;
            void options.openOwnEntry!(ownId, page).then((r) => {
              if (disposed) return;
              own.disabled = false;
              if (r.ok) {
                pending = null;
                resultBox.replaceChildren();
                manualMessage.textContent = `The page was opened as its own entry (${ownId}) below the results.`;
                announce(manualMessage.textContent);
              } else {
                msg.textContent = `${describeMismatch(ref.trinketId, verdict, lesson)} ${r.message}`;
                announce(r.message);
              }
            });
          });
          buttons.append(own);
        }
      } else {
        const use = el(doc, "button", undefined, "Use it anyway, unverified");
        use.type = "button";
        use.addEventListener("click", () => {
          const page = pending;
          pending = null;
          if (page !== null) showRecovered(page, "unverified");
        });
        buttons.append(use);
      }
      box.append(buttons, el(doc, "p", "hint", "Or paste or drop a different capture in the box above."));
      resultBox.append(box);
      announce(msg.textContent ?? "");
      manualStages.set("paste", "failed", verdict.kind === "mismatch" ? "The page is for another lesson." : "The page couldn't be matched to this embed.");
    }

    /** The identity check, then the lesson (Req 35.2 to 35.5). */
    function handleLesson(lesson: Lesson): void {
      const verdict = checkIdentity(ref.trinketId, lesson);
      if (verdict.kind === "match") {
        pending = null;
        showRecovered(lesson, "matched");
      } else {
        if (demo !== undefined) demo.onStage("extract", "failed", "The demonstration capture isn't for the demonstration embed.");
        showIdentityNotice(lesson, verdict);
      }
    }

    function handleText(raw: string, note?: string, viaAdapter = false, container?: Container): void {
      const page = container === undefined ? decodeSavedPage(raw) : { text: raw, container };
      const text = page.text;
      readNote = hasToolbar(text) ? TOOLBAR_NOTE : undefined;
      manualMessage.textContent = note ?? "";
      if (demo === undefined && !viaAdapter) {
        // The text arrived, so the visitor did open the capture and copy it.
        if (manualStages.views().find((v) => v.id === "open")?.state !== "done") manualStages.set("open", "done", "The text came from the capture.");
        manualStages.set("copy", "done", "Text received.");
      }
      pending = null;
      const extraction = extractLesson(text);
      if (extraction.ok) handleLesson(extraction.lesson);
      else if (extraction.error.kind === "no-lesson-object" && demo === undefined) {
        const diagnosis = diagnoseInput(text, page.container);
        showFailure(extraction.error, diagnosis.kind === "other" ? undefined : `${describeDiagnosis(diagnosis, stepsSentence)} (error: no lesson object)`);
      } else showFailure(extraction.error);
    }

    const inputHandlers = {
      onText: (text: string, note?: string, container?: Container) => handleText(text, note, false, container),
      onError: (e: ManualInputError) => handleError(describeManualError(e)),
    };
    const detachDrop = attachManualInput(area, dropZone, inputHandlers);
    const detachChooser = attachFileChooser(chooser, inputHandlers);
    detachInput = () => {
      detachDrop();
      detachChooser();
    };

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
        const why = `The bundled capture couldn't be read (${r.error.message}).`;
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
      if (runnerHost !== null && demo === undefined) place?.onHost?.(null);
      runnerHost?.destroy();
      runnerHost = null;
      area.value = "";
      root.remove();
    }

    if (demo !== undefined || place !== undefined) closeBtn.hidden = true;
    // A page that was already read needs neither the proxy nor the manual steps.
    // On the first screen the capture address is on the card and in "Where this came from"; the open-it-yourself steps are not needed.
    if (lessonGiven && place !== undefined) captureBox.hidden = true;
    if (lessonGiven) setAdapterLine(proxy === undefined ? "manual" : "proxy", "The lesson was read already.");
    else if (proxy !== undefined) void startProxy();
    else startManual();

    return { root, heading, destroy, handleLesson };
  }

  return {
    select(result, init) {
      if (result.status !== "recoverable" || result.entry === undefined) return;
      const key = referenceKey(result.reference);
      const existing = panels.get(key);
      mount.hidden = false;
      if (existing !== undefined) {
        existing.heading.focus();
        if (init?.lesson !== undefined) existing.handleLesson(init.lesson);
        return;
      }
      const panel = createPanel(result, result.entry, init?.lesson !== undefined);
      panels.set(key, panel);
      body.append(panel.root);
      // The demonstration's frame is the thing to look at; the heading is below it, so do not scroll to it.
      panel.heading.focus({ preventScroll: demo !== undefined || place !== undefined });
      if (init?.lesson !== undefined) panel.handleLesson(init.lesson);
      announce(`Opened lesson ${result.reference.trinketId}.`);
    },
    reset() {
      for (const p of panels.values()) p.destroy();
      panels.clear();
      if (place?.strip !== undefined) {
        place.strip.replaceChildren();
        place.strip.hidden = true;
      }
      mount.hidden = true;
    },
  };
}
