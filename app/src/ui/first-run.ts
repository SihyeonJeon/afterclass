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
import type { RunnerHost } from "../runner/host";
import { createLessonWorkspace } from "./lesson";
import { announce } from "./live-region";
import { mountWorksheet, type RecoveredEmbed, type Worksheet } from "./worksheet";

export const FIRST_RUN_LABEL = "Bring back a real worksheet";
export const FIRST_RUN_AGAIN_LABEL = "Bring it back again";
export const FIRST_RUN_RETRY_LABEL = "Try the real worksheet again";
export const OWN_EMBEDS_LABEL = "Paste your own embeds";

export const TILT_LABEL = "Tilt the board";
export const BOTH_ENGINES_LABEL = "Run on both engines";
/** Degrees the Yaw field is moved to, one after the other, by "Tilt the board". */
export const TILT_STEPS: readonly number[] = [90, 200];
/** Milliseconds the board runs untouched before the first step, and between steps. */
export const TILT_PAUSE_MS = 3000;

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
  /** Where the one-line strip of the two stages goes, between the progress and the result. */
  strip: HTMLElement;
  /** Where the two plain actions ("Tilt the board", "Run on both engines") go, next to the result. */
  tools: HTMLElement;
  /** Where the 14 frames go, below the result. */
  framesMount: HTMLElement;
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
  tiltPauseMs?: number;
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
    place: {
      frame: mounts.frame,
      slot: mounts.slot,
      strip: mounts.strip,
      onHost: (h) => {
        host = h;
      },
    },
  });

  let running = false;
  let opened = false;
  let run = 0;
  let read = 0;
  let failed = 0;
  let orientationResult: LookupResult | null = null;
  let compareResult: LookupResult | null = null;
  const worksheetEmbeds = new Map<string, RecoveredEmbed>();
  let compare: EngineCompare | null = null;
  let host: RunnerHost | null = null;
  let tiltRun = 0;

  const hintLine = doc.createElement("p");
  hintLine.className = "hint tools-hint";
  hintLine.textContent = "Each button works once its lesson is read.";
  const tilt = doc.createElement("button");
  tilt.type = "button";
  tilt.id = "tilt-start";
  tilt.textContent = TILT_LABEL;
  const both = doc.createElement("button");
  both.type = "button";
  both.id = "engine-compare-start";
  both.textContent = BOTH_ENGINES_LABEL;
  const toolRow = doc.createElement("div");
  toolRow.className = "tools-row";
  toolRow.append(tilt, both);
  mounts.tools.append(toolRow, hintLine);
  mounts.tools.hidden = true;
  const setTools = (): void => {
    tilt.disabled = orientationResult === null;
    both.disabled = compareResult === null;
    hintLine.hidden = !tilt.disabled && !both.disabled;
  };
  setTools();

  both.addEventListener("click", () => {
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
    mounts.panel.hidden = false;
    mounts.compare.scrollIntoView?.({ behavior: smooth(), block: "start" });
    say("Lesson on both engines: each column shows what its engine reported.");
  });

  tilt.addEventListener("click", () => void tiltTheBoard());

  /** Opens the orientation lesson, waits for it to run, then moves Yaw in steps. The values are emulated. */
  async function tiltTheBoard(): Promise<void> {
    if (orientationResult === null) return;
    const key = referenceKey(orientationResult.reference);
    const embed = worksheetEmbeds.get(key);
    if (embed === undefined) return;
    const mineTilt = ++tiltRun;
    const mineRun = run;
    openLesson(orientationResult, embed, false);
    say("Board is running. Yaw is about to move (emulated values).");
    const wait = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const target = host;
    // Wait for the runner to report "running" (the lesson loop reads Yaw on every pass).
    for (let i = 0; i < 120 && tiltRun === mineTilt && target !== null && !target.isRunning(); i += 1) await wait(250);
    if (tiltRun !== mineTilt || mineRun !== run || target === null || host !== target) return;
    for (const yaw of TILT_STEPS) {
      await wait(options.tiltPauseMs ?? TILT_PAUSE_MS);
      if (tiltRun !== mineTilt || mineRun !== run || host !== target) return;
      target.tilt(yaw);
      say(`Yaw set to ${yaw} degrees (emulated value). The lit pixel moves round the edge.`);
    }
  }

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
    if (explicit) (mounts.frame.closest(".first-side") ?? mounts.frame).scrollIntoView?.({ behavior: smooth(), block: "start" });
  };

  const worksheet: Worksheet = mountWorksheet({
    mount: mounts.worksheetMount,
    state,
    adapter,
    baseUrl: options.baseUrl,
    frames: true,
    outputMount: mounts.outputMount,
    listMount: mounts.framesMount,
    ...(options.pauseMs !== undefined ? { pauseMs: options.pauseMs } : {}),
    ...(options.sleep !== undefined ? { sleep: options.sleep } : {}),
    onRead: (result, embed) => {
      read += 1;
      worksheetEmbeds.set(referenceKey(result.reference), embed);
      if (result.reference.trinketId === ORIENTATION_SAMPLE_ID) orientationResult = result;
      if (result.reference.trinketId === COMPARE_SAMPLE_ID) compareResult = result;
      setTools();
      if (!opened) {
        opened = true;
        openLesson(result, embed, false);
        mounts.tools.hidden = false;
        // The result goes to the top of the screen once the page has its height (the first press scrolled before the frame existed).
        (mounts.frame.closest(".first-side") ?? mounts.frame).scrollIntoView?.({ behavior: smooth(), block: "start" });
        say(`Lesson ${result.reference.trinketId} is back and running.`);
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
    mounts.framesMount.hidden = true;
    mounts.tools.hidden = true;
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
    tiltRun += 1;
    mounts.tools.hidden = true;
    worksheet.abort();
    workspace.reset();
    mounts.worksheetMount.hidden = true;
    mounts.framesMount.hidden = true;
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
    orientationResult = null;
    compareResult = null;
    worksheetEmbeds.clear();
    setTools();
    compare?.destroy();
    compare = null;
    primary.disabled = true;
    mounts.firstScreen.setAttribute("data-demo", "on");
    mounts.frame.dataset.state = "dead";
    if (adapter === undefined) {
      await fallback("this build has no proxy to read captures with");
      return;
    }
    say(`Reading ${total} embeds from the Internet Archive, one at a time.`);
    const refs = parseReferences(worksheetSampleDocument());
    const results = await resolveReferences(refs, options.source);
    if (mine !== run) return;
    state.reset(results);
    mounts.worksheetMount.hidden = false;
    mounts.framesMount.hidden = false;
    worksheet.update(worksheetSampleDocument(), results);
    mounts.status.scrollIntoView?.({ behavior: smooth(), block: "start" });
    await worksheet.start();
    if (mine !== run || !running) return;
    running = false;
    primary.disabled = false;
    primary.textContent = FIRST_RUN_AGAIN_LABEL;
    showCredit();
    say(`${read} of ${total} embeds read from the archive${failed > 0 ? `, ${failed} failed (each frame says why)` : ""}. Press a frame to open its lesson.`);
  }

  primary.addEventListener("click", () => void start());
  return { start, stop, secondary, openOwnEmbeds };
}
