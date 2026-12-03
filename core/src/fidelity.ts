import type { TypeSegment } from "./types";

/**
 * Per-lesson fidelity classification (Req 6). Pure; no DOM, no network.
 * Copy here must never say "recovered", "revived" or "restored" and must never
 * claim that output matches the original Trinket output (Req 6.7, 6.8).
 */

export interface FidelityNote {
  /** Text shown to the visitor for this lesson. */
  text: string;
  /** Whether the Run control is offered. False means read-only files. */
  runOffered: boolean;
  kind: "python" | "python3" | "unsupported";
}

export const FIDELITY_TEXT_PYTHON =
  "This type ran in the browser on Skulpt originally; fidelity for this lesson is not verified until it is run.";
export const FIDELITY_TEXT_PYTHON3 =
  "This type originally ran on a server; its fidelity in this browser runtime is unknown.";
export const FIDELITY_TEXT_UNSUPPORTED =
  "The Runner does not support this type; files are shown as read-only text.";

export function classifyFidelity(type: TypeSegment | "unrecognized" | "unspecified" | string): FidelityNote {
  if (type === "python") {
    return { text: FIDELITY_TEXT_PYTHON, runOffered: true, kind: "python" };
  }
  if (type === "python3") {
    return { text: FIDELITY_TEXT_PYTHON3, runOffered: true, kind: "python3" };
  }
  return { text: FIDELITY_TEXT_UNSUPPORTED, runOffered: false, kind: "unsupported" };
}

/**
 * Top-level modules that Skulpt 1.2.0 is not known to provide.
 * Best-effort and conservative: this list is a documented set of commonly
 * imported modules, not a verified inventory of the Skulpt standard library.
 * A module absent from this list may still fail at run time.
 */
export const SKULPT_MISSING_MODULES: readonly string[] = [
  "numpy", "scipy", "pandas", "matplotlib", "sklearn", "PIL", "cv2",
  "requests", "urllib3", "bs4", "flask", "django",
  "pygame", "tkinter", "Tkinter", "pyglet", "kivy",
  "sqlite3", "socket", "threading", "multiprocessing", "subprocess",
  "asyncio", "ctypes", "sched", "signal", "select",
  "pathlib", "shutil", "tempfile", "dataclasses",
  "http", "smtplib", "email", "zipfile", "gzip", "uuid", "secrets",
  "sense_hat",
  "sympy", "seaborn", "plotly", "tensorflow", "torch",
];

const MISSING_SET: ReadonlySet<string> = new Set(SKULPT_MISSING_MODULES);

/**
 * Best-effort scan for imported top-level module names. Line-based; ignores
 * comments, handles `import a, b as c`, `from a.b import c`. Does not parse
 * strings or multi-line constructs. Never throws. Result is deduplicated, in
 * first-seen order.
 */
export function scanImports(code: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (name: string): void => {
    const top = name.split(".")[0];
    if (top && !seen.has(top)) {
      seen.add(top);
      found.push(top);
    }
  };
  if (typeof code !== "string") return found;
  for (const rawLine of code.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "");
    let m = /^\s*from\s+([A-Za-z_][\w]*(?:\.[A-Za-z_]\w*)*)\s+import\b/.exec(line);
    if (m) {
      add(m[1] ?? "");
      continue;
    }
    m = /^\s*import\s+(.+)$/.exec(line);
    if (m) {
      for (const part of (m[1] ?? "").split(",")) {
        const nm = /^\s*([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?:\s+as\s+[A-Za-z_]\w*)?\s*;?\s*$/.exec(part);
        if (nm) add(nm[1] ?? "");
      }
    }
  }
  return found;
}

/** Returns the given modules that Skulpt 1.2.0 is not known to provide. */
export function missingSkulptModules(modules: readonly string[]): string[] {
  const out: string[] = [];
  for (const m of modules) {
    const top = m.split(".")[0];
    if (top !== undefined && MISSING_SET.has(top) && !out.includes(top)) out.push(top);
  }
  return out;
}

/** Fidelity note addendum naming missing modules (Req 6.5). Empty if none. */
export function missingModulesNote(missing: readonly string[]): string {
  if (missing.length === 0) return "";
  const base = `Skulpt 1.2.0 does not provide: ${missing.join(", ")}. This lesson imports them, so it may fail to run here.`;
  return missing.includes("sense_hat") ? `${base} ${SENSE_HAT_NOTE}` : base;
}

/** Added when a lesson imports `sense_hat`. Trinket ran those lessons on its own Sense HAT emulator. */
export const SENSE_HAT_NOTE =
  "sense_hat used Trinket's Sense HAT emulator, which this Runner does not have.";

/**
 * Note about Trinket-hosted assets (images etc.). Their URLs pointed at Trinket's own
 * storage, which is offline; they are never fetched. Empty if there are none.
 * (This is the one place the word "recovered" appears, and it is a negative statement.)
 */
export function assetsNote(assetNames: readonly string[]): string {
  const n = assetNames.length;
  if (n === 0) return "";
  const named = assetNames.filter((a) => a !== "");
  const list = named.length > 0 ? ` Names: ${named.join(", ")}.` : "";
  return n === 1
    ? `1 asset was hosted by Trinket and is not recovered.${list}`
    : `${n} assets were hosted by Trinket and are not recovered.${list}`;
}

/** Text shown after a run ends in an import error (Req 6.6). */
export function importErrorNote(moduleName: string): string {
  return `The import of "${moduleName}" failed in the browser runtime. This comes from the browser runtime and not necessarily from the original lesson.`;
}
