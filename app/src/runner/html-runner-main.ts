/**
 * Entry of html-runner.html: the second runner kind, for lessons of type `html` (Req 49).
 *
 * It holds the lesson's files in the same editor as the Python runner, shows the page in
 * `lesson-frame.html` and lists, before anything is requested, what the page may ask for: Trinket's
 * images (archived image mode, off at the start) and external hosts (one control each, off at the
 * start). A page is shown with no allowed origin until a control is turned on.
 *
 * It speaks the same host messages as the Python runner (`load`, and `run` for Refresh), so the lesson
 * panel holds either page the same way. Lesson data comes only from `location.hash` or a `load`
 * message. All values reach the DOM as text.
 */

import { decodeFragment, type FragmentPayload } from "../../../core/src/fragment";
import { lessonHeading } from "../../../core/src/lesson-title";
import {
  FIXTURE_CAVEAT,
  cannotRunMessage,
  classifyFidelity,
  classifyLessonFidelity,
  typeTextFor,
} from "../../../core/src/fidelity";
import { assembleHtml, htmlFramePolicy, scanHtmlLesson, type HtmlScan } from "../../../core/src/html-lesson";
import { makeShow, parseFromFrame } from "../../../core/src/frame-messages";
import type { AssetReference } from "../../../core/src/types";
import { createEditor } from "./editor";
import {
  BLANK_IMAGE_DATA_URI,
  MODE_CONTROL_DESCRIPTION,
  MODE_OFF_LABEL,
  MODE_ON_LABEL,
  describeAssetResult,
  modeStateText,
  preloadArchivedImages,
  progressText,
  stallText,
  summaryLine,
  type AssetLoadResult,
  type StallInfo,
} from "./archived-images";
import { provenanceFor } from "./runner-model";
import { makeStatus, parseHostCommand, type RunnerState } from "./messages";

function must<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`html-runner.html is missing #${id}`);
  return el as T;
}

const els = {
  lessonTitle: must("lesson-title"),
  damaged: must("damaged"),
  waiting: must("waiting"),
  lesson: must("lesson"),
  editorHost: must("editor-host"),
  refresh: must<HTMLButtonElement>("refresh"),
  chooser: must("page-chooser"),
  select: must<HTMLSelectElement>("page-select"),
  runState: must("run-state"),
  frameHost: must("frame-host"),
  frameNote: must("frame-note"),
  networkState: must("network-state"),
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
  hostsSection: must("hosts-section"),
  hostsList: must("hosts-list"),
  fidelity: must("fidelity-note"),
  engine: must("engine-note"),
  notes: must("notes-list"),
  provText: must("prov-text"),
  provLink: must<HTMLAnchorElement>("prov-link"),
  provUrl: must("prov-url"),
  live: must("live"),
};

/** Longest wait for a new frame to say it is ready, in milliseconds. */
const FRAME_READY_TIMEOUT_MS = 10_000;
/** Longest wait for a frame that has been sent a page to say it was shown or refused. */
const FRAME_SHOW_TIMEOUT_MS = 10_000;

const editor = createEditor({});
els.editorHost.append(editor.element);

let payload: FragmentPayload | null = null;
let runOffered = false;
let assetRefs: AssetReference[] = [];
let scan: HtmlScan | null = null;
let currentPage: string | null = null;
let imageMode = false;
let assetResults = new Map<string, AssetLoadResult>();
let assetUrls = new Map<string, string>();
/** Origins the visitor allowed, one by one. */
const allowed = new Set<string>();
let frame: HTMLIFrameElement | null = null;
let showToken = 0;
let preloadAbort: AbortController | null = null;
let answerStall: ((tryRest: boolean) => void) | null = null;
let showing = false;

function post(state: RunnerState, detail?: string): void {
  if (window.parent === window) return;
  window.parent.postMessage(makeStatus(state, detail), "*");
}

function announce(text: string): void {
  els.live.textContent = text;
}

function setState(text: string): void {
  els.runState.textContent = text;
}

/* ---------- provenance and class ---------- */

function renderProvenance(p: FragmentPayload): void {
  const prov = provenanceFor(p);
  els.provText.textContent = prov.text;
  if (p.demo === true || prov.url === null) {
    els.provLink.removeAttribute("href");
    els.provLink.hidden = true;
    els.provUrl.textContent = p.demo === true ? "" : "The capture address isn't valid, so no Wayback link is shown.";
    els.provUrl.hidden = p.demo === true;
    return;
  }
  els.provLink.href = prov.url;
  els.provLink.textContent = "View the capture on the Wayback Machine";
  els.provLink.hidden = false;
  // Also shown as text: a sandboxed frame without allow-popups cannot open the link.
  els.provUrl.textContent = prov.url;
  els.provUrl.hidden = false;
}

function renderNotes(notes: readonly string[]): void {
  els.notes.replaceChildren();
  for (const n of notes) {
    const li = document.createElement("li");
    li.textContent = n;
    els.notes.append(li);
  }
  els.notes.hidden = notes.length === 0;
}

/* ---------- what the page may request ---------- */

function renderNetworkState(): void {
  const parts: string[] = [];
  const hosts = [...allowed];
  if (hosts.length === 0 && !(imageMode && assetUrls.size > 0)) {
    els.networkState.textContent = "Nothing is requested. The page's own files are all it can use. Each choice below is off until you turn it on.";
    return;
  }
  if (imageMode && assetUrls.size > 0) parts.push("web.archive.org (images only)");
  parts.push(...hosts.map((h) => h.replace(/^https?:\/\//, "")));
  els.networkState.textContent = `The page may request from: ${parts.join(", ")}. Everything else is blocked.`;
}

function renderAssets(): void {
  const names = scan?.assetsUsed ?? [];
  const used = assetRefs.filter((r) => names.includes(r.name));
  els.assetsSection.hidden = used.length === 0;
  els.assetsModeState.textContent = modeStateText(imageMode);
  els.assetsModeToggle.textContent = imageMode ? MODE_ON_LABEL : MODE_OFF_LABEL;
  els.assetsModeToggle.setAttribute("aria-pressed", imageMode ? "true" : "false");
  els.assetsModeDesc.textContent = MODE_CONTROL_DESCRIPTION;
  els.assetsList.replaceChildren();
  for (const r of used) {
    const li = document.createElement("li");
    const got = assetResults.get(r.name);
    li.textContent = `${r.name !== "" ? r.name : "(unnamed asset)"}: ${got !== undefined ? describeAssetResult(got) : "not loaded (archived images are off)"}`;
    els.assetsList.append(li);
  }
}

function renderHosts(): void {
  const hosts = scan?.hosts ?? [];
  // A host that is no longer in the page is no longer allowed.
  for (const o of [...allowed]) if (!hosts.some((h) => h.origin === o)) allowed.delete(o);
  els.hostsSection.hidden = hosts.length === 0;
  els.hostsList.replaceChildren();
  hosts.forEach((h, i) => {
    const li = document.createElement("li");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = `host-${i}`;
    box.checked = allowed.has(h.origin);
    const label = document.createElement("label");
    label.htmlFor = box.id;
    label.textContent = `Allow requests to ${h.host} (${h.origin.startsWith("http:") ? "plain http; " : ""}named by: ${h.kinds.join(", ")})`;
    box.addEventListener("change", () => {
      if (box.checked) allowed.add(h.origin);
      else allowed.delete(h.origin);
      announce(box.checked ? `Requests to ${h.host} are allowed.` : `Requests to ${h.host} are blocked.`);
      void show();
    });
    li.append(box, label);
    els.hostsList.append(li);
  });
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

function askAboutTheRest(info: StallInfo): Promise<boolean> {
  return new Promise((resolve) => {
    answerStall = (tryRest) => {
      answerStall = null;
      els.assetsStall.hidden = true;
      resolve(tryRest);
    };
    els.assetsStallText.textContent = stallText(info);
    els.assetsStall.hidden = false;
    els.assetsStallContinue.focus();
    announce(stallText(info));
  });
}

/** Loads the page's images from the archive while the mode is on, a few at a time. Sends nothing while it is off. */
async function prepareImages(names: readonly string[]): Promise<boolean> {
  assetUrls = new Map();
  assetResults = new Map();
  if (!imageMode || payload === null) return true;
  const wanted = assetRefs.filter((r) => names.includes(r.name) && r.name !== "" && r.url !== "");
  if (wanted.length === 0) return true;
  const control = (preloadAbort = new AbortController());
  els.assetsProgress.hidden = false;
  els.assetsProgress.textContent = progressText({ loaded: 0, failed: 0, total: wanted.length });
  announce(`Loading ${wanted.length} archived ${wanted.length === 1 ? "image" : "images"}.`);
  const result = await preloadArchivedImages({
    mode: true,
    assets: wanted,
    captureTimestamp: payload.captureTimestamp,
    loadImage: loadArchivedImage,
    blank: () => loadArchivedImage(BLANK_IMAGE_DATA_URI),
    signal: control.signal,
    onStall: askAboutTheRest,
    onProgress: (p) => {
      const text = progressText(p);
      els.assetsProgress.textContent = text;
      setState(`Loading images: ${text}`);
    },
  });
  preloadAbort = null;
  for (const r of result.results) {
    assetResults.set(r.name, r);
    if (r.outcome === "loaded" && r.url !== undefined) assetUrls.set(r.name, r.url);
  }
  const done = summaryLine(result.results);
  els.assetsProgress.textContent = control.signal.aborted ? `Stopped while loading images. ${done}` : done;
  announce(done);
  renderAssets();
  return !control.signal.aborted;
}

/* ---------- the frame ---------- */

function newFrame(): HTMLIFrameElement {
  const f = document.createElement("iframe");
  // Set before src so the sandbox applies to the first navigation. No allow-same-origin: the origin is opaque.
  f.setAttribute("sandbox", "allow-scripts");
  f.title = "Archived web page";
  f.setAttribute("src", "lesson-frame.html");
  return f;
}

function waitFor(f: HTMLIFrameElement, states: readonly string[], ms: number): Promise<string> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => done("timeout"), ms);
    function done(state: string): void {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(state);
    }
    function onMessage(event: MessageEvent): void {
      if (event.source !== f.contentWindow) return;
      const m = parseFromFrame(event.data);
      if (m !== null && m.type === "frame-status" && states.includes(m.state)) done(m.state);
    }
    window.addEventListener("message", onMessage);
  });
}

/** Shows the page again from the files in the editor. Resolves when the frame has answered. */
async function show(): Promise<void> {
  if (payload === null || !runOffered) return;
  const token = ++showToken;
  showing = true;
  els.refresh.disabled = true;
  els.frameNote.hidden = true;
  post("running");
  setState("Showing the page");

  const files = editor.getFiles();
  scan = scanHtmlLesson(files, assetRefs);
  if (currentPage === null || !scan.pages.includes(currentPage)) currentPage = scan.firstPage;
  renderHosts();
  renderPageChooser();
  if (preloadAbort !== null) preloadAbort.abort();
  const proceed = await prepareImages(scan.assetsUsed);
  if (token !== showToken) return;
  renderAssets();
  if (!proceed) {
    setState("Stopped while loading images");
    els.refresh.disabled = false;
    showing = false;
    post("stopped");
    return;
  }
  const assembly = assembleHtml(files, currentPage ?? undefined, { assetRefs, assetUrls });
  const policy = htmlFramePolicy({ origins: [...allowed], archiveImages: assetUrls.size > 0 });
  renderNetworkState();

  // A new frame for every show: whatever the last page started is torn down with it.
  const next = newFrame();
  frame?.remove();
  frame = next;
  const ready = waitFor(next, ["ready"], FRAME_READY_TIMEOUT_MS);
  els.frameHost.append(next);
  const state1 = await ready;
  if (token !== showToken) return;
  if (state1 !== "ready") {
    fail("The page frame didn't start, so nothing was shown.");
    return;
  }
  const answer = waitFor(next, ["shown", "refused"], FRAME_SHOW_TIMEOUT_MS);
  next.contentWindow?.postMessage(makeShow(policy, assembly.html), "*");
  const state2 = await answer;
  if (token !== showToken) return;
  if (state2 === "shown") {
    els.refresh.disabled = false;
    showing = false;
    setState(assembly.page !== null ? `Showing ${assembly.page}` : "No page to show");
    announce(assembly.page !== null ? `Showing ${assembly.page}.` : "No page to show.");
    post("finished");
  } else if (state2 === "refused") {
    next.remove();
    fail("This browser didn't apply the page's request policy, so nothing was shown. The policy is what keeps the page from making requests.");
  } else {
    fail("The page frame didn't answer, so nothing was shown.");
  }
}

function fail(message: string): void {
  els.refresh.disabled = false;
  showing = false;
  setState("Not shown");
  els.frameNote.textContent = message;
  els.frameNote.hidden = false;
  announce(message);
  post("error", message);
}

function renderPageChooser(): void {
  const pages = scan?.pages ?? [];
  els.chooser.hidden = pages.length < 2;
  els.select.replaceChildren();
  for (const name of pages) {
    const o = document.createElement("option");
    o.value = name;
    o.textContent = name;
    o.selected = name === currentPage;
    els.select.append(o);
  }
}

/* ---------- loading a lesson ---------- */

function showDamaged(): void {
  payload = null;
  runOffered = false;
  els.lesson.hidden = true;
  els.waiting.hidden = true;
  els.damaged.hidden = false;
  els.lessonTitle.textContent = "Lesson unavailable";
  document.title = "Lesson unavailable";
  announce("This link is damaged. Nothing was shown.");
  post("damaged");
}

function loadPayload(p: FragmentPayload): void {
  showToken++;
  preloadAbort?.abort();
  frame?.remove();
  frame = null;
  allowed.clear();
  assetUrls = new Map();
  assetResults = new Map();
  els.damaged.hidden = true;
  els.waiting.hidden = true;
  els.lesson.hidden = false;
  els.frameNote.hidden = true;

  payload = p;
  const title = lessonHeading(p.name, p.originalUrl);
  els.lessonTitle.textContent = title;
  document.title = `${title} (archived copy)`;

  assetRefs = p.assetReferences ?? [];
  const verdict = classifyLessonFidelity(
    { files: p.files, language: "html", assetNames: p.assetNames ?? [], assetReferences: assetRefs },
    { type: "html" },
  );
  const typeNote = classifyFidelity("html");
  runOffered = verdict.runOffered;
  editor.setFiles(p.files);
  // The files can be edited and the page shown again, unless there is no page to show.
  editor.setReadOnly(!runOffered);
  els.fidelity.textContent =
    verdict.fidelityClass === "can't run here"
      ? `Fidelity class: ${verdict.fidelityClass}. ${cannotRunMessage(verdict)}`
      : `Fidelity class: ${verdict.fidelityClass}. ${typeTextFor(verdict, typeNote.text)} ${FIXTURE_CAVEAT}`.replace("  ", " ");
  els.engine.textContent = "Runner for this lesson: a sandboxed frame (opaque origin, scripts allowed, no network unless allowed above).";
  renderNotes(verdict.fidelityClass === "can't run here" ? [] : verdict.notes);
  renderProvenance(p);

  scan = scanHtmlLesson(p.files, assetRefs);
  currentPage = scan.firstPage;
  imageMode = p.archivedImageMode === true && scan.assetsUsed.length > 0;
  els.assetsProgress.hidden = true;
  els.assetsProgress.textContent = "";
  els.assetsStall.hidden = true;
  renderAssets();
  renderHosts();
  renderPageChooser();
  renderNetworkState();

  els.refresh.hidden = !runOffered;
  els.chooser.hidden = !runOffered || (scan.pages.length < 2);
  els.runState.hidden = !runOffered;
  els.frameHost.parentElement!.hidden = !runOffered;
  must("network-section").hidden = !runOffered;
  els.refresh.disabled = !runOffered;
  setState(runOffered ? "Not shown yet" : "Nothing to show");
  announce(`Loaded ${title}.`);
  post("loaded");
  if (runOffered) void show();
}

function loadFragmentText(fragment: string): void {
  if (showing) {
    post("error", "A page is being shown. Wait for it before loading another lesson.");
    return;
  }
  const r = decodeFragment(fragment);
  if (!r.ok) {
    showDamaged();
    return;
  }
  if (r.payload.language !== "html") {
    // This page runs lessons of type html only. A Python lesson belongs to runner.html.
    showDamaged();
    return;
  }
  loadPayload(r.payload);
}

/* ---------- events ---------- */

els.refresh.addEventListener("click", () => void show());
els.select.addEventListener("change", () => {
  currentPage = els.select.value;
  void show();
});
els.assetsModeToggle.addEventListener("click", () => {
  if (showing) return;
  imageMode = !imageMode;
  renderAssets();
  announce(modeStateText(imageMode));
  void show();
});
els.assetsStallContinue.addEventListener("click", () => answerStall?.(true));
els.assetsStallSkip.addEventListener("click", () => answerStall?.(false));

window.addEventListener("message", (event: MessageEvent) => {
  // The host: only the embedding parent, and only the exact shapes.
  if (window.parent !== window && event.source === window.parent) {
    const cmd = parseHostCommand(event.data);
    if (cmd === null) return;
    if (cmd.type === "load") loadFragmentText(cmd.fragment);
    else if (cmd.type === "run") void show();
    return;
  }
  // The lesson frame: its bridge reports a click on a link. The name is checked against the lesson's own pages.
  if (frame === null || event.source !== frame.contentWindow) return;
  const m = parseFromFrame(event.data);
  if (m === null) return;
  if (m.type === "page-link") {
    if (scan !== null && scan.pages.includes(m.name)) {
      currentPage = m.name;
      void show();
    }
  } else if (m.type === "link-out") {
    els.frameNote.textContent = `A link to ${m.url} wasn't followed. Links out of a lesson page aren't opened from here.`;
    els.frameNote.hidden = false;
    announce(els.frameNote.textContent);
  }
});

/* ---------- start ---------- */

if (location.hash.length > 1) {
  loadFragmentText(location.hash);
} else {
  els.waiting.hidden = false;
  els.lesson.hidden = true;
  els.damaged.hidden = true;
  announce("Waiting for a lesson.");
  post("ready");
}
