/**
 * What the visitor brings to the capture box, and what to tell them when it is the wrong thing.
 * Pure; no DOM, no network. Never throws.
 *
 * - `detectPlatform` and `keysFor`: the exact keys for view source, select all and copy.
 * - `diagnoseInput`: when no lesson was read, which kind of input it was.
 * - `describeDiagnosis`: one plain message per kind, with what to do instead.
 */

import type { Container } from "./saved-page";

/* ---------- platform ---------- */

export type OsName = "windows" | "mac" | "linux" | "ios" | "android" | "other";
export type BrowserName = "chrome" | "edge" | "firefox" | "safari" | "opera" | "other";

export interface Platform {
  os: OsName;
  browser: BrowserName;
  /** A phone or tablet: no drag and drop, view source is awkward. */
  touch: boolean;
}

export interface NavigatorFacts {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
}

export function detectPlatform(nav: NavigatorFacts): Platform {
  const ua = String(nav.userAgent ?? "");
  const plat = String(nav.platform ?? "");
  const touchPoints = Number(nav.maxTouchPoints ?? 0);
  let os: OsName = "other";
  if (/iPhone|iPod|iPad/.test(ua) || (/Mac/.test(plat) && touchPoints > 1)) os = "ios";
  else if (/Android/.test(ua)) os = "android";
  else if (/Windows|Win32|Win64/.test(ua + plat)) os = "windows";
  else if (/Macintosh|Mac OS X|MacIntel/.test(ua + plat)) os = "mac";
  else if (/Linux|X11|CrOS/.test(ua + plat)) os = "linux";

  let browser: BrowserName = "other";
  if (/Edg(?:e|A|iOS)?\//.test(ua)) browser = "edge";
  else if (/OPR\/|Opera/.test(ua)) browser = "opera";
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = "firefox";
  else if (/Chrome\/|CriOS\//.test(ua)) browser = "chrome";
  else if (/Safari\//.test(ua)) browser = "safari";
  return { os, browser, touch: os === "ios" || os === "android" };
}

export interface Keys {
  /** The key combination for view source, or undefined when the browser has none. */
  viewSource: string | undefined;
  selectAll: string;
  copy: string;
  /** One more sentence about view source, if the browser needs a setting first. */
  viewSourceNote: string | undefined;
}

/** The exact keys for one detected platform. For an unknown one, every platform's keys are listed. */
export function keysFor(p: Platform): Keys {
  if (p.os === "mac") {
    const viewSource = p.browser === "firefox" ? "Cmd+U" : "Cmd+Option+U";
    return {
      viewSource,
      selectAll: "Cmd+A",
      copy: "Cmd+C",
      viewSourceNote:
        p.browser === "safari"
          ? "Safari shows the source only after you turn on the Develop menu: Safari > Settings > Advanced > Show features for web developers."
          : undefined,
    };
  }
  if (p.os === "windows" || p.os === "linux") {
    return { viewSource: "Ctrl+U", selectAll: "Ctrl+A", copy: "Ctrl+C", viewSourceNote: undefined };
  }
  if (p.os === "ios" || p.os === "android") {
    return { viewSource: undefined, selectAll: "touch and hold, then Select All", copy: "Copy", viewSourceNote: undefined };
  }
  return {
    viewSource: "Ctrl+U (Windows, Linux), Cmd+Option+U (Mac with Chrome, Edge or Safari), Cmd+U (Mac with Firefox)",
    selectAll: "Ctrl+A (Cmd+A on a Mac)",
    copy: "Ctrl+C (Cmd+C on a Mac)",
    viewSourceNote: undefined,
  };
}

export interface ManualSteps {
  /** The step that gets the page source out of the capture tab. */
  copyStep: string;
  /** The equal alternative: save the page and bring the file. */
  saveStep: string;
  /** What a phone visitor should do, or undefined on a desktop. */
  phoneNote: string | undefined;
  /** One sentence naming the platform the keys are for. */
  platformLine: string;
}

const PLATFORM_NAMES: Record<OsName, string> = {
  windows: "Windows",
  mac: "macOS",
  linux: "Linux",
  ios: "iPhone or iPad",
  android: "Android",
  other: "an unknown system",
};
const BROWSER_NAMES: Record<BrowserName, string> = {
  chrome: "Chrome",
  edge: "Edge",
  firefox: "Firefox",
  safari: "Safari",
  opera: "Opera",
  other: "an unknown browser",
};

/** Wording of the two routes for a detected platform. */
export function manualSteps(p: Platform): ManualSteps {
  const k = keysFor(p);
  const platformLine = `Keys shown for ${BROWSER_NAMES[p.browser]} on ${PLATFORM_NAMES[p.os]}, from what your browser reports.`;
  if (p.os === "ios") {
    return {
      copyStep: "Safari on an iPhone or iPad has no view source. Use the saved-file route instead.",
      saveStep:
        "With the capture open, tap Share, then Options at the top, choose Web Archive, and save it to Files. Then choose that file with the button below.",
      phoneNote:
        "On a phone the saved-file route is the one to use. It hasn't been tested on a phone here; it follows Apple's description of saving a Web Archive.",
      platformLine,
    };
  }
  if (p.os === "android") {
    return {
      copyStep:
        "Put view-source: in front of the address in the address bar, open it, touch and hold the text, choose Select All, then Copy. Come back to this page and paste into the box.",
      saveStep:
        "Don't use \"Download page\" in Chrome's menu. Chrome saves that as an MHTML file without the page's scripts, and the lesson is in a script.",
      phoneNote:
        "On a phone the view-source: route is the one to use. It hasn't been tested on a phone here.",
      platformLine,
    };
  }
  const viewSource =
    k.viewSource === undefined ? "Use your browser's view source command." : `Press ${k.viewSource} to open the page source.`;
  const note = k.viewSourceNote !== undefined ? ` ${k.viewSourceNote}` : "";
  return {
    copyStep: `In that tab: ${viewSource} Then press ${k.selectAll} and ${k.copy}.${note}`,
    saveStep:
      "Or save the page and drop the file on the box: press Ctrl+S (Cmd+S on a Mac) and choose \"Webpage, HTML only\" or \"Webpage, complete\" (Safari: Page Source or Web Archive). A \"single file\" .mhtml save from Chrome or Edge leaves the lesson out.",
    phoneNote: undefined,
    platformLine,
  };
}

/* ---------- what was brought ---------- */

export type InputKind =
  | "empty"
  | "link"
  | "shutdown-notice"
  | "not-archived"
  | "mhtml-without-scripts"
  | "visible-text"
  | "page-without-lesson"
  | "toolbar-without-lesson"
  | "other";

export interface InputDiagnosis {
  kind: InputKind;
  /** For a link: the address as given. */
  url?: string;
}

const LINK_RE = /^(?:view-source:)?https?:\/\/[^\s<>"']+$/i;
/** Marks of the page the archive wraps around a capture when the address has no `id_`. */
const TOOLBAR_RE = /__wm\.wombat\(|web-static\.archive\.org\/_static|wm-ipp-base|bundle-playback\.js/;
const NOTICE_RE = /Trinket embed notice|This Trinket is no longer available|Trinket shut down on/i;
const NOT_ARCHIVED_RE =
  /(?:has not|hasn['\u2019]t) archived that URL|Got an HTTP \d{3} response at crawl time|This URL has been excluded|Page cannot be displayed due to robots\.txt|Wayback Machine doesn['\u2019]t have that page archived/i;

/** True when the text is the archive's toolbar version of a page. */
export function hasToolbar(text: string): boolean {
  return TOOLBAR_RE.test(text);
}

/**
 * Which kind of input this was, for text from which no lesson could be read. `container` is what
 * `decodeSavedPage` found. Never throws.
 */
export function diagnoseInput(text: string, container: Container = "text"): InputDiagnosis {
  try {
    const trimmed = String(text).trim();
    if (trimmed === "") return { kind: "empty" };
    const firstLine = trimmed.split(/\r?\n/).filter((l) => !l.startsWith("#"))[0]?.trim() ?? "";
    if (LINK_RE.test(trimmed)) return { kind: "link", url: trimmed.replace(/^view-source:/i, "") };
    if (trimmed.split(/\r?\n/).filter((l) => l.trim() !== "" && !l.startsWith("#")).length === 1 && LINK_RE.test(firstLine)) {
      return { kind: "link", url: firstLine.replace(/^view-source:/i, "") };
    }
    if (NOT_ARCHIVED_RE.test(trimmed)) return { kind: "not-archived" };
    if (NOTICE_RE.test(trimmed)) return { kind: "shutdown-notice" };
    if (container === "mhtml") return { kind: "mhtml-without-scripts" };
    if (hasToolbar(trimmed)) return { kind: "toolbar-without-lesson" };
    if (!/[<>]/.test(trimmed)) return { kind: "visible-text" };
    if (/<\s*(?:!doctype|html|head|body|script|div)\b/i.test(trimmed)) return { kind: "page-without-lesson" };
    return { kind: "other" };
  } catch {
    return { kind: "other" };
  }
}

/** The note shown when a lesson was read from the toolbar version of a page. */
export const TOOLBAR_NOTE =
  "This is the archive's toolbar version of the page (its address has no id_ after the date). The lesson was read from it. The archive rewrote some web addresses inside it, so images may not be found. The capture link above ends in id_ and gives the original text.";

/**
 * One message for a diagnosis. It says which kind of input arrived and what to do instead.
 * `steps` is the sentence that lists the steps again (see `manualSteps`).
 */
export function describeDiagnosis(d: InputDiagnosis, steps: string): string {
  switch (d.kind) {
    case "empty":
      return "Nothing arrived: the box or the file was empty. " + steps;
    case "link":
      return (
        "That is the address of the capture, not the capture itself. This page can't open it for you: the archive doesn't let other web pages read its captures, so the browser blocks the request. " +
        "Open the address in your browser, then bring the page here. " +
        steps
      );
    case "shutdown-notice":
      return (
        "That is Trinket's own shutdown notice, the page trinket.io shows now. The lesson isn't on it. Open the archive link above, which ends in id_ and a capture date, instead of the trinket.io address. " +
        steps
      );
    case "not-archived":
      return (
        "That is the archive's \"not archived\" page. The address you opened has no capture, often because the original address had a query string such as ?toggleCode=true that was left off. Use the link above exactly as given. " +
        steps
      );
    case "mhtml-without-scripts":
      return (
        "That file is an MHTML save. Chrome and Edge leave the page's scripts out of MHTML, and the lesson is in a script, so it isn't in this file. Save the page again as \"Webpage, HTML only\" or \"Webpage, complete\", or copy the page source. " +
        steps
      );
    case "visible-text":
      return (
        "That is the text of the page as it looks, not its source. The lesson sits in the page's script, which the visible text leaves out. Copy the page source instead, or drop a saved page. " +
        steps
      );
    case "toolbar-without-lesson":
      return (
        "That is the archive's toolbar version of a page, and no lesson was found in it. Open the link above, which ends in id_ after the date, and copy that page. " +
        steps
      );
    case "page-without-lesson":
      return (
        "That is a web page, but it has no lesson in it. It may be a different page or a different kind of embed, or the capture may be an empty player. Check that you opened the link above. " +
        steps
      );
    case "other":
      return "No lesson was found in that text. " + steps;
  }
}
