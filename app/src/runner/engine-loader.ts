/**
 * Engine selection for the Runner page (Req 16.7, 16.8).
 *
 * Both engines define the global `Sk`. runner.html loads the stock engine with static
 * script tags. The fork engine (and processing.sk with Processing.js) is loaded on first
 * need by adding same-origin script elements; before it loads, the stock `Sk` is set
 * aside, and `activateEngine` swaps the global back and forth between runs. A run never
 * overlaps a swap: the Runner refuses to load a lesson while a program is running.
 *
 * Only static files under vendor/ are loaded, never a URL taken from lesson data.
 */

import { ENGINE_LABEL, type EngineKind } from "../../../core/src/fidelity";

type SkGlobal = { builtinFiles?: { files: Record<string, string> } } | undefined;

const FORK_SCRIPTS = [
  "vendor/skulpt-dist/skulpt.min.js",
  "vendor/skulpt-dist/skulpt-stdlib.js",
  "vendor/processing-sk/processing.min.js",
  "vendor/processing-sk/processing-sk-min.js",
] as const;

const loaded: Partial<Record<EngineKind, SkGlobal>> = {};
let forkLoading: Promise<boolean> | null = null;

function g(): { Sk?: SkGlobal; ProcessingSk?: unknown } {
  return globalThis as { Sk?: SkGlobal; ProcessingSk?: unknown };
}

/**
 * In the standalone page the fork's files are data blocks (`<script type="text/plain" data-src>`),
 * not files on a server. The block's text becomes an inline script, which the page's policy
 * allows by hash. Returns null on the ordinary Runner page.
 */
function inlineSource(src: string): string | null {
  for (const block of Array.from(document.getElementsByTagName("script"))) {
    if (block.type === "text/plain" && block.dataset["src"] === src) return block.textContent ?? "";
  }
  return null;
}

function loadScript(src: string): Promise<void> {
  const inline = inlineSource(src);
  if (inline !== null) {
    const el = document.createElement("script");
    el.textContent = inline;
    document.head.append(el);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.append(el);
  });
}

/** Call once at start-up, after the static stock scripts ran. */
export function registerStockEngine(): void {
  if (g().Sk !== undefined) loaded.stock = g().Sk;
}

async function loadFork(): Promise<boolean> {
  const stash = g().Sk;
  try {
    // The engine scripts begin `var Sk = Sk || {}`; clear the global so the fork gets its own object.
    g().Sk = undefined;
    for (const src of FORK_SCRIPTS) await loadScript(src);
    const fork = g().Sk;
    if (fork === undefined) return false;
    if (fork.builtinFiles && g().ProcessingSk !== undefined) {
      fork.builtinFiles.files["src/lib/processing.js"] = "var $builtinmodule = ProcessingSk.main";
    }
    loaded.fork = fork;
    return true;
  } catch {
    return false;
  } finally {
    g().Sk = stash;
  }
}

/** Makes `Sk` the chosen engine. Returns false when that engine could not be loaded. */
export async function activateEngine(kind: EngineKind): Promise<boolean> {
  if (kind === "fork" && loaded.fork === undefined) {
    forkLoading ??= loadFork();
    if (!(await forkLoading)) {
      forkLoading = null;
      return false;
    }
  }
  const sk = loaded[kind];
  if (sk === undefined) return false;
  g().Sk = sk;
  return true;
}

export function engineLabel(kind: EngineKind): string {
  return ENGINE_LABEL[kind];
}
