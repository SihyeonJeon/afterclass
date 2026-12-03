/**
 * The first run (Req 59): one press takes the 14 embeds of a real public worksheet through the
 * same steps a pasted worksheet takes. The addresses come from `core/src/worksheet-sample.ts`; the
 * lessons are fetched through the proxy at press time and nothing of them ships with the page.
 *
 * Dead frames come back one at a time (the Worksheet component in frames mode), the first lesson
 * read runs in the first screen's frame, and at the end the block and the rewritten worksheet show.
 * When the build has no proxy, or the first embed can't be read, the bundled demonstration runs
 * instead and one sentence says which one is showing and why.
 */

import type { CaptureAdapter } from "../../../core/src/adapter";
import { resolveReferences, type IndexSource } from "../../../core/src/index-lookup";
import { parseReferences } from "../../../core/src/parse-refs";
import type { LookupResult } from "../../../core/src/types";
import {
  COMPARE_SAMPLE_ID,
  ORIENTATION_SAMPLE_ID,
  WORKSHEET_ATTRIBUTION,
  WORKSHEET_SAMPLE_IDS,
  worksheetSampleDocument,
} from "../../../core/src/worksheet-sample";
import type { FetchOutcome } from "../../../core/src/worksheet";
import { createBatchState, referenceKey } from "./batch-state";
import { mountEngineCompare, type EngineCompare } from "./engine-compare";
import { runnerPageFor } from "../../../core/src/type-support";
import type { DemoHandle } from "./demo";
import { createLessonWorkspace } from "./lesson";
import { announce } from "./live-region";
import { mountWorksheet, type RecoveredEmbed, type Worksheet } from "./worksheet";

export const FIRST_RUN_LABEL = "Bring back a real worksheet";
export const FIRST_RUN_AGAIN_LABEL = "Bring it back again";
export const FIRST_RUN_RETRY_LABEL = "Try the real worksheet again";
export const OWN_EMBEDS_LABEL = "Paste your own embeds";

export function firstRunNote(count: number): string {
  return `${count} embeds from Raspberry Pi Foundation Sense HAT worksheets, ${WORKSHEET_ATTRIBUTION.licence}.`;
}

/** The sentence that names which one is showing after a failure (Req 59.6). */
export function fallbackSentence(reason: string): string {
  return `The real worksheet couldn't be read just now (${reason.replace(/\.$/, "")}). What is showing is the bundled demonstration: a lesson written for this project, and no recovered lesson.`;
}

export interface FirstRunMounts {
  /** `#first-run`: the buttons go here. */
  actions: HTMLElement;
  status: HTMLElement;
  worksheetMount: HTMLElement;
  frame: HTMLElement;
  slot: HTMLElement;
  firstScreen: HTMLElement;
  panel: HTMLElement;
  lessonMount: HTMLElement;
  outputMount: HTMLElement;
  credit: HTMLElement;
  /** Where the two-engine comparison goes (inside the panel). */
  compare: HTMLElement;
  /** The box of `#own-embeds`, opened by the second control. */
  ownEmbeds: HTMLElement;
  /** Called after the box is opened, to focus its field. */
  onOwnEmbedsOpened?: () => void;
}

export interface FirstRunOptions {
  mounts: FirstRunMounts;
  /** The proxy adapter, or undefined for a build with no proxy. */
  adapter: CaptureAdapter | undefined;
  source: IndexSource;
  baseUrl: string;
  /** The bundled demonstration, started when the real worksheet can't be read. */
  demo: () => DemoHandle;
  /** Test hooks. */
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface FirstRun {
  start(): Promise<void>;
  /** Stops a run in progress and puts the frame back (the demonstration took over, or a new run starts). */
  stop(): void;
  /** The element that holds the secondary controls (the demonstration's button goes here). */
  secondary: HTMLElement;
  openOwnEmbeds(): void;
}

export function mountFirstRun(options: FirstRunOptions): FirstRun {
  const { mounts, adapter } = options;
  const doc = mounts.actions.ownerDocument;
  const total = WORKSHEET_SAMPLE_IDS.length;
  const state = createBatchState();

  const primary = doc.createElement("button");
  primary.type = "button";
  primary.id = "first-run-start";
  primary.className = "primary";
  primary.textContent = FIRST_RUN_LABEL;
  primary.setAttribute("aria-describedby", "first-run-note");
  const note = doc.createElement("p");
  note.id = "first-run-note";
  note.className = "hint";
  note.textContent = firstRunNote(total);

  const secondary = doc.createElement("div");
  secondary.className = "first-run-secondary";
  const own = doc.createElement("button");
  own.type = "button";
  own.id = "own-embeds-toggle";
  own.className = "link-button";
  own.textContent = OWN_EMBEDS_LABEL;
  own.setAttribute("aria-expanded", "false");
  own.setAttribute("aria-controls", mounts.ownEmbeds.id);
  secondary.append(own);
  mounts.actions.append(primary, note, secondary);

  function openOwnEmbeds(): void {
    mounts.ownEmbeds.hidden = false;
    own.setAttribute("aria-expanded", "true");
    mounts.onOwnEmbedsOpened?.();
  }
  own.addEventListener("click", () => {
    if (mounts.ownEmbeds.hidden) openOwnEmbeds();
    else {
      mounts.ownEmbeds.hidden = true;
      own.setAttribute("aria-expanded", "false");
    }
  });

  const workspace = createLessonWorkspace({
    mount: mounts.lessonMount,
    state,
    proxy: adapter,
    place: { frame: mounts.frame, slot: mounts.slot },
  });

  let running = false;
  let opened = false;
  let run = 0;
  let read = 0;
  let failed = 0;
  let orientationRead = false;
  let compareResult: LookupResult | null = null;
  let compare: EngineCompare | null = null;
  const compareButton = doc.createElement("button");
  compareButton.type = "button";
  compareButton.id = "engine-compare-start";
  compareButton.textContent = `Run lesson ${COMPARE_SAMPLE_ID} on both engines`;
  compareButton.hidden = true;
  compareButton.addEventListener("click", () => {
    const key = compareResult === null ? undefined : referenceKey(compareResult.reference);
    const entry = key === undefined ? undefined : state.get(key);
    if (entry === undefined || entry.outcome.phase !== "recovered") return;
    compare?.destroy();
    compare = mountEngineCompare({
      mount: mounts.compare,
      fragment: entry.outcome.fragment,
      runnerUrl: runnerPageFor(entry.outcome.payload.language),
      chosen: "fork",
      lessonId: COMPARE_SAMPLE_ID,
    });
    mounts.compare.scrollIntoView?.({ behavior: smooth(), block: "start" });
  });
  mounts.compare.before(compareButton);

  const smooth = (): ScrollBehavior => (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  const say = (text: string): void => {
    mounts.status.textContent = text;
    announce(text);
  };

  const openLesson = (result: LookupResult, embed: RecoveredEmbed, explicit = true): void => {
    if (embed.lesson === undefined) return;
    workspace.reset();
    workspace.select(result, { lesson: embed.lesson });
    mounts.panel.hidden = false;
    if (explicit) mounts.frame.scrollIntoView?.({ behavior: smooth(), block: "start" });
  };

  const worksheet: Worksheet = mountWorksheet({
    mount: mounts.worksheetMount,
    state,
    adapter,
    baseUrl: options.baseUrl,
    frames: true,
    outputMount: mounts.outputMount,
    ...(options.pauseMs !== undefined ? { pauseMs: options.pauseMs } : {}),
    ...(options.sleep !== undefined ? { sleep: options.sleep } : {}),
    onRead: (result, embed) => {
      read += 1;
      if (result.reference.trinketId === ORIENTATION_SAMPLE_ID) orientationRead = true;
      if (result.reference.trinketId === COMPARE_SAMPLE_ID) compareResult = result;
      if (!opened) {
        opened = true;
        openLesson(result, embed, false);
        say(`Lesson ${result.reference.trinketId} came back and is running in the frame. The other frames come back one at a time.`);
      }
    },
    onOpen: (result, embed) => openLesson(result, embed),
    onOutcome: (_result, outcome: FetchOutcome, index) => {
      if (outcome.ok) return;
      failed += 1;
      if (index === 0 && !opened) void fallback(outcome.reason);
    },
  });

  function showCredit(): void {
    const a = WORKSHEET_ATTRIBUTION;
    mounts.credit.replaceChildren();
    mounts.credit.append(doc.createTextNode(`Embeds from guides by the ${a.author}, `));
    const lic = doc.createElement("a");
    lic.href = a.licenceUrl;
    lic.rel = "noopener noreferrer";
    lic.textContent = a.licence;
    mounts.credit.append(lic, doc.createTextNode(". Sources: "));
    a.sources.forEach((src, i) => {
      const link = doc.createElement("a");
      link.href = src;
      link.rel = "noopener noreferrer";
      link.textContent = new URL(src).pathname.slice(1);
      mounts.credit.append(link, doc.createTextNode(i < a.sources.length - 1 ? ", " : ". "));
    });
    mounts.credit.append(doc.createTextNode("The lessons were read from the Internet Archive when the button was pressed. None of their text ships with this page."));
    mounts.credit.hidden = false;
  }

  async function fallback(reason: string): Promise<void> {
    const mine = run;
    worksheet.abort();
    workspace.reset();
    mounts.worksheetMount.hidden = true;
    mounts.panel.hidden = true;
    mounts.credit.hidden = true;
    running = false;
    primary.disabled = false;
    primary.textContent = FIRST_RUN_RETRY_LABEL;
    await options.demo().start();
    if (mine !== run) return;
    say(fallbackSentence(reason));
  }

  function stop(): void {
    run += 1;
    compare?.destroy();
    compare = null;
    compareButton.hidden = true;
    worksheet.abort();
    workspace.reset();
    mounts.worksheetMount.hidden = true;
    mounts.panel.hidden = true;
    mounts.credit.hidden = true;
    mounts.status.textContent = "";
    running = false;
    primary.disabled = false;
  }

  async function start(): Promise<void> {
    if (running) return;
    stop();
    options.demo().stop();
    const mine = run;
    running = true;
    opened = false;
    read = 0;
    failed = 0;
    orientationRead = false;
    compareResult = null;
    compare?.destroy();
    compare = null;
    compareButton.hidden = true;
    primary.disabled = true;
    mounts.firstScreen.setAttribute("data-demo", "on");
    mounts.frame.dataset.state = "dead";
    if (adapter === undefined) {
      await fallback("this build has no proxy to read captures with");
      return;
    }
    say(`Reading ${total} embeds from the Internet Archive, one at a time. The first lesson opens as soon as it is read.`);
    const refs = parseReferences(worksheetSampleDocument());
    const results = await resolveReferences(refs, options.source);
    if (mine !== run) return;
    state.reset(results);
    mounts.worksheetMount.hidden = false;
    worksheet.update(worksheetSampleDocument(), results);
    mounts.status.scrollIntoView?.({ behavior: smooth(), block: "start" });
    await worksheet.start();
    if (mine !== run || !running) return;
    running = false;
    primary.disabled = false;
    primary.textContent = FIRST_RUN_AGAIN_LABEL;
    showCredit();
    compareButton.hidden = compareResult === null;
    const hint = orientationRead
      ? ` Frame ${ORIENTATION_SAMPLE_ID} reads the board's orientation: open it and set Yaw in the emulator, and a lit pixel moves round the edge. The values are emulated.`
      : "";
    say(`${read} of ${total} embeds read from the archive${failed > 0 ? `, ${failed} failed (each frame says why)` : ""}. Press a frame to open its lesson.${hint}${compareResult !== null ? ` Frame ${COMPARE_SAMPLE_ID} can run on both Python engines side by side.` : ""}`);
  }

  primary.addEventListener("click", () => void start());
  return { start, stop, secondary, openOwnEmbeds };
}
