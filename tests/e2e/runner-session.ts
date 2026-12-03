/**
 * Runs lesson code through the built Runner page (dist/runner.html) in a real browser,
 * inside an iframe sandboxed with the same attribute the app uses, served from a different
 * origin than the Runner (like the real deployment). Used by tasks 22.4 and 27.1.
 *
 * Requires `npm run build` first. No lesson content leaves the machine.
 */

import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import type { Browser, FrameLocator, Page, Route } from "@playwright/test";
import { encodeFragment } from "../../core/src/fragment";
import { RUNNER_STOP_TIMEOUT_MS } from "../../core/src/limits";
import type { ObservedResult } from "../../core/src/engine-report";
import { RUNNER_SANDBOX } from "../../app/src/runner/host";
import { RUNNING_STATE_TEXT } from "../../app/src/runner/runner-model";
import { ROOT } from "./runtime-measure";

const DIST = join(ROOT, "dist");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

function listen(server: Server): Promise<string> {
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      if (a === null || typeof a === "string") return fail(new Error("no address"));
      ok(`http://127.0.0.1:${a.port}`);
    });
  });
}

export interface RunnerServers {
  runnerOrigin: string;
  hostOrigin: string;
  /** Sets the HTML the host origin serves. */
  setHostHtml(html: string): void;
  close(): void;
}

export async function serveRunner(): Promise<RunnerServers> {
  if (!existsSync(join(DIST, "runner.html"))) throw new Error("dist/runner.html is missing; run `npm run build` first");
  const runner = createServer((req, res) => {
    void (async () => {
      const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      const file = normalize(join(DIST, path.endsWith("/") ? path + "index.html" : path));
      res.setHeader("Access-Control-Allow-Origin", "*");
      if (!file.startsWith(DIST + sep) || !existsSync(file) || !statSync(file).isFile()) {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
      res.setHeader("Content-Type", MIME[extname(file)] ?? "application/octet-stream");
      res.end(await readFile(file));
    })().catch(() => {
      res.statusCode = 500;
      res.end("error");
    });
  });
  let html = "<!doctype html><title>host</title>";
  const host = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(html);
  });
  const runnerOrigin = await listen(runner);
  const hostOrigin = await listen(host);
  return {
    runnerOrigin,
    hostOrigin,
    setHostHtml: (h) => void (html = h),
    close() {
      runner.close();
      host.close();
    },
  };
}

export interface RunnerLesson {
  files: { name: string; content: string }[];
  name?: string;
  language?: string;
  assetNames?: string[];
  assetReferences?: { name: string; url: string }[];
  archivedImageMode?: boolean;
}

export interface RunnerOutcome {
  /** Text of the run-state element when the run ended, or "" when it never ended. */
  state: string;
  output: string;
  observed: ObservedResult;
  engineNote: string;
  fidelityNote: string;
  importsNote: string;
  /** Text of the archived-image mode state line, "" when the section is hidden. */
  imageModeState: string;
  imageModeButton: string;
  imageModeSectionVisible: boolean;
  turtleCanvases: number;
  processingCanvases: number;
  ledCells: number;
  /** Every request URL the browser made for this session. */
  requests: string[];
  /** Pixels of the Processing canvas that are neither black nor transparent (0 when there is none). */
  processingLitPixels: number;
  /** Console messages about a Content Security Policy violation (there should be none). */
  cspViolations: string[];
  /** Every distinct text of the image progress line, in order. */
  progressSeen: string[];
  /** Every text the run-state element held, with Date.now() when it appeared. */
  stateLog: { t: number; text: string }[];
  /** Time of the click on Run (Date.now()). */
  clickedAt: number;
  /** Text of the images section's progress/summary line after the run. */
  assetsProgressFinal: string;
  /** Text of each entry of the asset list after the run. */
  assetItems: string[];
  /** The question shown when the first assets all failed ("" when it never appeared). */
  stallQuestion: string;
  /** Archive requests made when the question appeared, and after waiting 1.5 s with it open. */
  stallRequests: { atQuestion: string[]; afterWaiting: string[] };
  /** Origin of the Runner document as the Runner itself sees it. */
  runnerSelfOrigin: string;
  sandboxAttribute: string;
  /** Whether the Runner could read its parent's document (it must not). */
  parentReadable: boolean;
}

export interface RunOptions {
  inputs?: string[];
  /** Give up waiting for the run to end after this many ms. Default 20 s. */
  timeoutMs?: number;
  /**
   * Answer requests to web.archive.org instead of the network: "image" a transparent 1x1 GIF,
   * "opaque" a 1x1 red PNG (so a sketch that draws it leaves red pixels), "fail" a network failure.
   */
  fakeArchive?: "image" | "opaque" | "fail";
  /** Answer every request to web.archive.org with this function instead (takes precedence over `fakeArchive`). */
  archiveRoute?: (route: Route) => Promise<void> | void;
  /** Force the engine for a measurement (`runner.html?engine=`). */
  engine?: "stock" | "fork";
  /** Selectors to click in the Runner before pressing Run. */
  clickBeforeRun?: string[];
  /** Answer the question that appears when the first assets all fail: click "try the rest" or "skip the rest and run". */
  stallAnswer?: "try" | "skip";
  /** Click Stop this long after the run started, and report how long the Runner took to say Stopped. */
  stopAfterMs?: number;
}

function parseFailure(output: string): ObservedResult {
  const first = output.split("\n").filter((l) => l.trim() !== "").pop() ?? "";
  // formatRunError writes "Type: message" then "  in file, line N" then optional notes.
  const m = /^([A-Za-z_][\w.]*)(?:: (.*))?$/m.exec(output.split("\n").filter((l) => /^[A-Za-z_][\w.]*(: |$)/.test(l))[0] ?? first);
  return {
    kind: "finished with a failure",
    errorType: m?.[1] ?? "Error",
    message: (m?.[2] ?? "").slice(0, 300),
  };
}

export async function runInRunner(
  browser: Browser,
  servers: RunnerServers,
  lesson: RunnerLesson,
  options: RunOptions = {},
): Promise<RunnerOutcome & { stopMs?: number }> {
  const encoded = encodeFragment({
    files: lesson.files,
    name: lesson.name ?? "Fidelity fixture",
    language: lesson.language ?? "python",
    captureTimestamp: "20200102030405",
    originalUrl: "https://trinket.io/embed/python/f1d000000a",
    ...(lesson.assetNames !== undefined ? { assetNames: lesson.assetNames } : {}),
    ...(lesson.assetReferences !== undefined ? { assetReferences: lesson.assetReferences } : {}),
    ...(lesson.archivedImageMode === true ? { archivedImageMode: true } : {}),
  });
  const fragment = encoded.startsWith("#") ? encoded : `#${encoded}`;
  servers.setHostHtml(
    `<!doctype html><title>host</title><iframe id="f" title="runner" sandbox="${RUNNER_SANDBOX}" ` +
      `style="width:1000px;height:900px" src="${servers.runnerOrigin}/runner.html${options.engine !== undefined ? `?engine=${options.engine}` : ""}${fragment}"></iframe>`,
  );
  const context = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
  const requests: string[] = [];
  context.on("request", (r) => requests.push(r.url()));
  const cspViolations: string[] = [];
  context.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text().slice(0, 300));
  });
  if (options.archiveRoute !== undefined) {
    await context.route("https://web.archive.org/**", options.archiveRoute);
  } else if (options.fakeArchive !== undefined) {
    const mode = options.fakeArchive;
    await context.route("https://web.archive.org/**", (route) =>
      mode === "opaque"
        ? route.fulfill({
            status: 200,
            contentType: "image/png",
            body: Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
              "base64",
            ),
          })
        : mode === "image"
        ? route.fulfill({
            status: 200,
            contentType: "image/gif",
            body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"),
          })
        : route.abort("failed"),
    );
  }
  const page: Page = await context.newPage();
  try {
    await page.goto(servers.hostOrigin + "/");
    const frame: FrameLocator = page.frameLocator("#f");
    await frame.locator("#lesson:not([hidden])").waitFor({ timeout: 15_000 });
    const timeoutMs = options.timeoutMs ?? 20_000;
    // Run is enabled once the engine for this lesson has loaded.
    await frame.locator("#run:not([disabled])").waitFor({ timeout: 15_000 });
    for (const sel of options.clickBeforeRun ?? []) await frame.locator(sel).click();
    // Log every text of the run-state and of the image progress line, with the time, from inside the Runner.
    await frame.locator("#run-state").evaluate(
      `(() => { window.__log = []; window.__progress = [];
         const s = document.getElementById("run-state"); const p = document.getElementById("assets-progress");
         new MutationObserver(() => window.__log.push({ t: Date.now(), text: s.textContent })).observe(s, { childList: true, characterData: true, subtree: true });
         new MutationObserver(() => { const x = p.textContent; if (x && window.__progress[window.__progress.length - 1] !== x) window.__progress.push(x); }).observe(p, { childList: true, characterData: true, subtree: true }); })()`,
    );
    const clickedAt = Date.now();
    await frame.locator("#run").click();
    let stopMs: number | undefined;
    let state = "";
    const inputs = [...(options.inputs ?? [])]; // a copy: the loop below shifts from it
    const deadline = Date.now() + timeoutMs;
    let stopped = false;
    let stallQuestion = "";
    const stallRequests = { atQuestion: [] as string[], afterWaiting: [] as string[] };
    const startedAt = Date.now();
    while (Date.now() < deadline) {
      const text = (await frame.locator("#run-state").textContent()) ?? "";
      if (/^(Finished|Stopped by an error|Stopped)$/.test(text)) {
        state = text;
        break;
      }
      if (options.stallAnswer !== undefined && stallQuestion === "" && (await frame.locator("#assets-stall:not([hidden])").count()) > 0) {
        stallQuestion = (await frame.locator("#assets-stall-text").textContent()) ?? "";
        stallRequests.atQuestion = requests.filter((u) => u.startsWith("https://web.archive.org/"));
        await page.waitForTimeout(1500);
        stallRequests.afterWaiting = requests.filter((u) => u.startsWith("https://web.archive.org/"));
        await frame.locator(options.stallAnswer === "try" ? "#assets-stall-continue" : "#assets-stall-skip").click();
        continue;
      }
      if (inputs.length > 0 && (await frame.locator(".input-prompt input").count()) > 0) {
        const field = frame.locator(".input-prompt input");
        await field.fill(inputs.shift() ?? "");
        await field.press("Enter");
        continue;
      }
      if (options.stopAfterMs !== undefined && !stopped && Date.now() - startedAt >= options.stopAfterMs && text === RUNNING_STATE_TEXT) {
        stopped = true;
        // Time from the click input to the Runner's own "Stopped" text, measured in the Runner document.
        await frame.locator("#stop").evaluate(
          `(() => { const btn = document.getElementById("stop"); const t = (window.__stopTiming = {});
             btn.addEventListener("click", (ev) => { t.click = ev.timeStamp; }, { capture: true });
             const s = document.getElementById("run-state");
             new MutationObserver(() => { if (s.textContent === "Stopped" && t.stopped === undefined) t.stopped = performance.now(); })
               .observe(s, { childList: true, characterData: true, subtree: true }); })()`,
        );
        await frame.locator("#stop").click();
      }
      await page.waitForTimeout(50);
    }
    if (stopped) {
      const timing = (await frame
        .locator("#stop")
        .evaluate("(window.__stopTiming || {})")) as { click?: number; stopped?: number };
      if (timing.click !== undefined && timing.stopped !== undefined) stopMs = Math.round(timing.stopped - timing.click);
    }
    const text = async (sel: string): Promise<string> => (await frame.locator(sel).textContent()) ?? "";
    const logged = (await frame.locator("#run-state").evaluate("({ log: window.__log || [], progress: window.__progress || [] })")) as {
      log: { t: number; text: string }[];
      progress: string[];
    };
    const assetItems = await frame.locator("#assets-list li").allTextContents();
    const assetsProgressFinal = (await frame.locator("#assets-progress").textContent()) ?? "";
    const output = await text("#output");
    let observed: ObservedResult;
    if (state === "Finished") observed = { kind: "finished normally" };
    else if (state === "Stopped by an error") observed = parseFailure(output);
    else observed = { kind: "did not finish" };
    const probe = (await frame.locator("#lesson-title").evaluate(
      `(() => { var parentReadable = true; try { void window.parent.document.title; } catch (e) { parentReadable = false; }
         var f = window.frameElement; return { origin: String(self.origin), parentReadable: parentReadable,
           turtle: document.querySelectorAll("#turtle canvas").length,
           processing: document.querySelectorAll("#processing canvas").length,
           led: document.querySelectorAll("#sense-hat-matrix [data-led]").length }; })()`,
    )) as { origin: string; parentReadable: boolean; turtle: number; processing: number; led: number };
    const sandboxAttribute = await page.locator("#f").getAttribute("sandbox");
    // Count canvas pixels that are not black or transparent: a drawn archived image leaves some.
    // The canvas is tainted by the cross-origin image (as in real use), so its pixels cannot be read
    // from inside the Runner. A screenshot of the element is decoded on the host page instead.
    let processingLitPixels = 0;
    if (probe.processing > 0) {
      const shot = (await frame.locator("#processing canvas").first().screenshot()).toString("base64");
      processingLitPixels = (await page.evaluate(
        `new Promise((ok) => { var img = new Image(); img.onload = () => { var c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
           var x = c.getContext("2d"); x.drawImage(img, 0, 0); var d = x.getImageData(0, 0, c.width, c.height).data, n = 0;
           for (var i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && (d[i] | d[i + 1] | d[i + 2]) > 0) n++; ok(n); };
           img.onerror = () => ok(-1); img.src = "data:image/png;base64,${shot}"; })`,
      )) as number;
    }
    return {
      state,
      output,
      observed,
      engineNote: await text("#engine-note"),
      fidelityNote: await text("#fidelity-note"),
      importsNote: await text("#imports-note"),
      imageModeState: await text("#assets-mode-state"),
      imageModeButton: await text("#assets-mode-toggle"),
      imageModeSectionVisible: await frame.locator("#assets-section").isVisible(),
      turtleCanvases: probe.turtle,
      processingCanvases: probe.processing,
      ledCells: probe.led,
      requests,
      cspViolations,
      progressSeen: logged.progress,
      stateLog: logged.log,
      clickedAt,
      assetItems,
      assetsProgressFinal,
      processingLitPixels,
      stallQuestion,
      stallRequests,
      runnerSelfOrigin: probe.origin,
      sandboxAttribute: sandboxAttribute ?? "",
      parentReadable: probe.parentReadable,
      ...(stopMs !== undefined ? { stopMs } : {}),
    };
  } finally {
    await context.close();
  }
}

export { RUNNER_STOP_TIMEOUT_MS };
