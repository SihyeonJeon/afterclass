/**
 * Archived image mode (Req 19, 32). Off by default.
 *
 * While the mode is off nothing here calls the image loader, so no request goes to
 * web.archive.org or to an asset URL. While it is on, every asset in the lesson's asset list is
 * loaded as an image before the program starts (not only the names found in the source: a name
 * can be built at run time). Each asset tries the attempts of `imageAttempts` in order
 * (latest capture, the lesson's date, the shutdown) and keeps the first that loads. An asset
 * that fails every attempt is named in the output and replaced by a blank image so the
 * program continues.
 *
 * The loader and the timers are injected: the Runner passes ones that use an `Image` and the
 * browser's timers; tests pass mocks and fake timers.
 */

import { ATTEMPT_LABEL, imageAttempts, type AttemptKind } from "../../../core/src/asset-images";
import type { AssetReference } from "../../../core/src/types";

/** A transparent 1x1 GIF, used in place of an image that could not be loaded. */
export const BLANK_IMAGE_DATA_URI = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** Images loading at the same time (Req 32.4). */
export const IMAGE_CONCURRENCY = 6;
/**
 * Time for one attempt, in milliseconds (Req 37.1). The probe measured loads of up to 16.9 s
 * through the archive's redirect at parallelism 1, 3 and 6 (docs/runtime-fidelity.md). An
 * `Image` shows no sign that data is arriving, so this is a fixed limit: 1.5 times the longest
 * load, rounded up to 30 s.
 */
export const IMAGE_ATTEMPT_TIMEOUT_MS = 30000;
/** Time for all attempts of one asset, in milliseconds: 1.5 times the attempt limit (Req 37.1). */
export const IMAGE_ASSET_TIMEOUT_MS = 45000;
/** Assets that must settle as failed, with none loaded, before the visitor is asked (Req 37.4). */
export const STALL_AFTER = 3;

/**
 * `Image` loader: resolves with the loaded image, or rejects when it cannot be loaded. When the
 * signal aborts, the loader should stop the request and reject.
 */
export type ImageLoader = (url: string, signal?: AbortSignal) => Promise<unknown>;

export interface AssetLoadResult {
  name: string;
  outcome: "loaded" | "failed";
  /** Which attempt loaded. Absent when the asset failed. */
  attempt?: AttemptKind;
  /** The address that loaded. Absent when the asset failed. */
  url?: string;
  /** Number of requests made for this asset. */
  tried: number;
  /** True when the visitor chose to skip the rest and no request was made for this asset. */
  skipped?: boolean;
}

/** What the visitor is asked when the first assets all failed on every attempt (Req 37.4). */
export interface StallInfo {
  /** Assets that have settled, all failed. */
  settled: number;
  /** Assets not started yet. */
  remaining: number;
}

export interface PreloadProgress {
  loaded: number;
  failed: number;
  total: number;
}

export interface PreloadResult {
  /** Asset name to loaded image (or the blank replacement). */
  images: Map<string, unknown>;
  /** Names that failed to load. */
  failed: string[];
  /** The archived URLs that were requested, in the order they were started. Empty when the mode is off. */
  requested: string[];
  /** One entry per asset, in list order. */
  results: AssetLoadResult[];
}

export interface TimerApi {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PreloadOptions {
  mode: boolean;
  assets: readonly AssetReference[];
  captureTimestamp: string;
  loadImage: ImageLoader;
  /** What replaces an image that did not load. */
  blank: () => Promise<unknown>;
  onProgress?: (p: PreloadProgress) => void;
  signal?: AbortSignal;
  concurrency?: number;
  /**
   * Called at most once, when `stallAfter` assets have failed on every attempt and none has
   * loaded. New assets wait for the answer: true tries the rest, false skips them (Req 37.4).
   */
  onStall?: (info: StallInfo) => Promise<boolean>;
  stallAfter?: number;
  attemptTimeoutMs?: number;
  assetTimeoutMs?: number;
  timers?: TimerApi;
}

function basename(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? name;
}

/**
 * The asset references a lesson uses: those whose name (or its last path part) appears in the
 * lesson source text. When none does (the names are built at run time), all of them.
 */
export function assetsUsedBy(code: string, refs: readonly AssetReference[]): AssetReference[] {
  const usable = refs.filter((r) => r.name !== "" && r.url !== "");
  const literal = usable.filter((r) => code.includes(r.name) || code.includes(basename(r.name)));
  return literal.length > 0 ? literal : usable;
}

class Settled extends Error {}

/** Loads one attempt with a timer. Rejects on error, timeout or abort. */
function attemptOnce(url: string, load: ImageLoader, ms: number, outer: AbortSignal | undefined, timers: TimerApi): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const own = new AbortController();
    let done = false;
    let handle: unknown;
    const finish = (fn: () => void): void => {
      if (done) return;
      done = true;
      timers.clearTimeout(handle);
      outer?.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = (): void => {
      own.abort();
      finish(() => reject(new Settled("aborted")));
    };
    if (outer?.aborted) return reject(new Settled("aborted"));
    outer?.addEventListener("abort", onAbort);
    handle = timers.setTimeout(() => {
      own.abort();
      finish(() => reject(new Settled("timeout")));
    }, ms);
    load(url, own.signal).then(
      (img) => finish(() => resolve(img)),
      () => finish(() => reject(new Settled("error"))),
    );
  });
}

/**
 * Load the archived copy of every asset. When `mode` is false this returns at once and never
 * calls `loadImage`. At most `concurrency` assets load at the same time. Never rejects.
 */
export async function preloadArchivedImages(options: PreloadOptions): Promise<PreloadResult> {
  const result: PreloadResult = { images: new Map(), failed: [], requested: [], results: [] };
  if (!options.mode) return result;
  const timers: TimerApi = options.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  const attemptMs = options.attemptTimeoutMs ?? IMAGE_ATTEMPT_TIMEOUT_MS;
  const assetMs = options.assetTimeoutMs ?? IMAGE_ASSET_TIMEOUT_MS;
  const seen = new Set<string>();
  const assets = options.assets.filter((r) => {
    if (r.name === "" || r.url === "" || seen.has(r.name)) return false;
    seen.add(r.name);
    return true;
  });
  const slots: (AssetLoadResult | undefined)[] = new Array(assets.length).fill(undefined);
  const imageSlots: unknown[] = new Array(assets.length).fill(undefined);
  const progress: PreloadProgress = { loaded: 0, failed: 0, total: assets.length };
  options.onProgress?.({ ...progress });

  let asked = false;
  let skipRest = false;
  let stallAnswer: Promise<void> | null = null;
  const stallAfter = options.stallAfter ?? STALL_AFTER;

  let next = 0;

  async function loadAsset(index: number): Promise<void> {
    const ref = assets[index]!;
    if (skipRest) {
      imageSlots[index] = await options.blank();
      slots[index] = { name: ref.name, outcome: "failed", tried: 0, skipped: true };
      progress.failed++;
      options.onProgress?.({ ...progress });
      return;
    }
    const attempts = imageAttempts(options.captureTimestamp, ref.url);
    const startedAt = Date.now();
    const out: AssetLoadResult = { name: ref.name, outcome: "failed", tried: 0 };
    for (const attempt of attempts) {
      if (options.signal?.aborted) break;
      const left = assetMs - (Date.now() - startedAt);
      if (left <= 0) break;
      out.tried++;
      result.requested.push(attempt.url);
      try {
        imageSlots[index] = await attemptOnce(attempt.url, options.loadImage, Math.min(attemptMs, left), options.signal, timers);
        out.outcome = "loaded";
        out.attempt = attempt.kind;
        out.url = attempt.url;
        break;
      } catch {
        // try the next one
      }
    }
    if (out.outcome === "failed") imageSlots[index] = await options.blank();
    slots[index] = out;
    if (out.outcome === "loaded") progress.loaded++;
    else progress.failed++;
    options.onProgress?.({ ...progress });
    if (!asked && options.onStall !== undefined && !options.signal?.aborted && progress.loaded === 0 && progress.failed >= stallAfter && next < assets.length) {
      asked = true;
      stallAnswer = options.onStall({ settled: progress.failed, remaining: assets.length - next }).then(
        (again) => {
          skipRest = !again;
        },
        () => {
          skipRest = true;
        },
      );
    }
  }

  const worker = async (): Promise<void> => {
    while (true) {
      if (stallAnswer !== null) await stallAnswer;
      if (next >= assets.length) break;
      const mine = next++;
      await loadAsset(mine);
    }
  };
  const width = Math.max(1, Math.min(options.concurrency ?? IMAGE_CONCURRENCY, assets.length));
  await Promise.all(Array.from({ length: width }, () => worker()));

  assets.forEach((ref, i) => {
    const r = slots[i];
    if (r === undefined) return;
    result.results.push(r);
    result.images.set(ref.name, imageSlots[i]);
    if (r.outcome === "failed") result.failed.push(ref.name);
  });
  return result;
}

/** "7 of 21 images loaded", with ", 2 not loaded" when some failed (Req 32.5). */
export function progressText(p: PreloadProgress): string {
  const noun = p.total === 1 ? "image" : "images";
  return `${p.loaded} of ${p.total} ${noun} loaded${p.failed > 0 ? `, ${p.failed} not loaded` : ""}`;
}

/** Words beside one asset after the run started (Req 32.2). */
export function describeAssetResult(r: AssetLoadResult): string {
  if (r.outcome === "loaded" && r.attempt !== undefined) {
    return r.tried === 1 ? `loaded (${ATTEMPT_LABEL[r.attempt]})` : `loaded (${ATTEMPT_LABEL[r.attempt]}, attempt ${r.tried})`;
  }
  if (r.skipped === true) return "not loaded (skipped, no request was made)";
  return r.tried === 0 ? "not loaded (no request was made)" : `not loaded (tried ${r.tried} ${r.tried === 1 ? "capture" : "captures"})`;
}

/** The question shown when the first assets all failed on every attempt (Req 37.4). */
export function stallText(info: StallInfo): string {
  const rest = info.remaining === 1 ? "1 more image is" : `${info.remaining} more images are`;
  return `None of the first ${info.settled} images loaded from web.archive.org (up to 3 captures tried for each), so the archive may have no image captures for this lesson. ${rest} still to try. Try the rest, or skip them and run the program without them?`;
}

/** One summary line, shown in the images section after loading (Req 32.2). Not written to the program's output. */
export function summaryLine(results: readonly AssetLoadResult[]): string {
  const loaded = results.filter((r) => r.outcome === "loaded");
  const by = (k: AttemptKind): number => loaded.filter((r) => r.attempt === k).length;
  const parts = (["latest", "lesson", "shutdown"] as const).filter((k) => by(k) > 0).map((k) => `${by(k)} from the ${ATTEMPT_LABEL[k]}`);
  const failed = results.filter((r) => r.outcome === "failed").map((r) => r.name);
  const head = `${loaded.length} of ${results.length} images loaded${parts.length > 0 ? ` (${parts.join(", ")})` : ""}.`;
  return failed.length > 0 ? `${head} Not loaded: ${failed.join(", ")}.` : head;
}

/**
 * Value for `Sk.TurtleGraphics.assets`: a function from the name the lesson passes to the
 * loaded image, or undefined when there is none (mode off, or an asset the lesson does not
 * have). Both engines call it as `assets(name)` and accept an image object in return.
 */
export function createAssetLookup(images: ReadonlyMap<string, unknown>): (name: string) => unknown {
  return (name: string) => images.get(name) ?? images.get(basename(name));
}

/** Text shown for the mode state. */
export function modeStateText(on: boolean): string {
  return on
    ? "Archived image mode is on: the images this lesson uses are requested from web.archive.org when you run it."
    : "Archived image mode is off: no request goes to web.archive.org or to any asset address.";
}

export const MODE_ON_LABEL = "stop loading archived images";
export const MODE_OFF_LABEL = "load archived images from web.archive.org";

/**
 * Description of the control (Req 19.11). The policy allows web.archive.org images at all
 * times because a meta policy is static; the control is what stops the page from asking.
 */
export const MODE_CONTROL_DESCRIPTION =
  "Loading archived images contacts the Internet Archive from your browser. The page's security policy always allows images from web.archive.org and nothing else; the page itself sends no request there until you turn this on.";

/** Error types and messages a failed image load or a missing asset file produces in the engines. */
const IMAGE_FAILURE_RE = /IOError|FileNotFound|No such file|ExternalError|not found|image/i;

/**
 * Text added to a failed run when the lesson uses assets Trinket hosted (Req 23.2, 23.3).
 * Mode off: says how many images the lesson needs and names the control. Mode on: names the
 * images that were requested and, when the preload already failed for some, those. Returns
 * undefined when the lesson uses no asset or the error does not look like a missing image.
 */
export function imageFailureNote(
  mode: boolean,
  used: readonly AssetReference[],
  error: { type: string; message: string },
  failedNames: readonly string[],
): string | undefined {
  if (used.length === 0) return undefined;
  const names = used.map((r) => r.name);
  const mentionsAsset = names.some((n) => n !== "" && error.message.includes(n.split("/").pop() ?? n));
  if (!mentionsAsset && !IMAGE_FAILURE_RE.test(`${error.type} ${error.message}`)) return undefined;
  const count = used.length === 1 ? "1 image" : `${used.length} images`;
  const list = names.filter((n) => n !== "").join(", ");
  if (!mode) {
    return `This lesson needs ${count} that Trinket hosted (${list}). Trinket's copies are gone and nothing was requested. To try the Internet Archive's copies, use the "${MODE_OFF_LABEL}" control, then run again. Not every image was archived.`;
  }
  const failed = failedNames.length > 0 ? ` These did not load from web.archive.org: ${failedNames.join(", ")}.` : "";
  return `This lesson needs ${count} that Trinket hosted (${list}), requested from web.archive.org because archived image mode is on.${failed} An image the archive doesn't have stops the program here.`;
}
