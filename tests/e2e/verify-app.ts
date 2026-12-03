/**
 * Real-browser verification of the built app (task 14 checkpoint).
 *
 * Run after `npm run build`:  npx tsx tests/e2e/verify-app.ts   (or `npm run verify:app`)
 *
 * Serves dist/ from a tiny static server that behaves like GitHub Pages
 * (Access-Control-Allow-Origin: *, mounted at "/" and at a sub-path), then drives
 * the real UI with headless Chromium using the MANUAL adapter only:
 * paste embed -> look up -> Recover -> paste/drop capture -> run in the sandboxed
 * runner frame -> read the Replacement_URL -> open it in a fresh offline context.
 *
 * This is a standalone script. It is not a Playwright test file and is not picked up
 * by vitest (vitest.config.ts excludes tests/e2e).
 */

import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type FrameLocator,
  type Locator,
  type Page,
} from "@playwright/test";
import { RUNNER_STOP_TIMEOUT_MS } from "../../core/src/limits";
import { FIXTURES, type Fixture } from "../fixtures/index";
import { buildVerifyReport, renderVerifyReportText } from "../../core/src/engine-report";
import { measureFixtureTable, measureRulesComparison, measureLessonDefects, measureRunnerRows, measureVariants, writeDocTables, writeEngineTable } from "./engine-table";
import { measureDefaultComparison, renderComparisonMarkdown } from "./default-comparison";
import { launch, serveHarness } from "./runtime-measure";
import { serveRunner } from "./runner-session";
import { RUNTIME_FIXTURES } from "../fixtures/runtime/index";
import { IDENTITY_HOST, IDENTITY_LONG, IDENTITY_NONE, IDENTITY_OWN, type IdentityFixture } from "../fixtures/identity";
import { runRegressionChecks } from "./regression";
import { savedPageWriters } from "../../core/src/saved-page";
import { unzipSync, strFromU8 } from "fflate";
import { encodeFragment } from "../../core/src/fragment";
import { OUTPUT_CAP_CHARS } from "../../core/src/output-cap";
import { RUNNING_STATE_TEXT } from "../../app/src/runner/runner-model";
import { FLOOD_FILES, LONG_FIXTURE, LONG_MAIN } from "../fixtures/long";
import { bookmarkletUrl } from "../../core/src/handoff";
import { openPaste } from "./open-paste";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const DIST = join(ROOT, "dist");
const CAPTURES = join(ROOT, "tests", "fixtures", "captures");
const SUB_PATH = "/sub/dir/";
const STEP_TIMEOUT = 20_000;

/* ---------- assertion bookkeeping ---------- */

interface Result {
  group: string;
  name: string;
  ok: boolean;
  detail: string;
}
const results: Result[] = [];
let currentGroup = "";

function group(name: string): void {
  currentGroup = name;
  console.log(`\n== ${name}`);
}

function check(name: string, ok: boolean, detail = ""): boolean {
  results.push({ group: currentGroup, name, ok, detail });
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${name}${!ok && detail !== "" ? `\n        ${detail}` : ""}`);
  return ok;
}

/** Runs a step; a thrown error (timeout, missing element) becomes one failed assertion. */
async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    const v = await fn();
    return v;
  } catch (e) {
    check(name, false, e instanceof Error ? e.message.split("\n")[0] ?? String(e) : String(e));
    return undefined;
  }
}

/* ---------- static server (GitHub Pages lookalike) ---------- */

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

interface Served {
  server: Server;
  origin: string;
}

function listen(server: Server): Promise<string> {
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr === null || typeof addr === "string") return fail(new Error("no address"));
      ok(`http://127.0.0.1:${addr.port}`);
    });
  });
}

const FIXTURE_INDEX = join(ROOT, "tests", "fixtures", "index");

/**
 * Serves dist/ at "/" and again at SUB_PATH. Like Pages: CORS *, no directory listing.
 * With `fixtureIndex` the files under /index/ come from tests/fixtures/index/ (the made-up IDs
 * of the fixtures) instead of the real index in dist/. Without it, the built index is served.
 */
async function serveDist(fixtureIndex = false): Promise<Served> {
  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://x");
      let path = decodeURIComponent(url.pathname);
      if (path.startsWith(SUB_PATH)) path = "/" + path.slice(SUB_PATH.length);
      if (path.endsWith("/")) path += "index.html";
      const overlay = fixtureIndex && path.startsWith("/index/");
      const root = overlay ? FIXTURE_INDEX : DIST;
      const file = normalize(join(root, overlay ? path.slice("/index/".length) : path));
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "no-store");
      if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain");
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
  return { server, origin: await listen(server) };
}

/** A second origin that serves one page: whatever HTML a test sets (a teacher's page). */
async function serveHostPage(): Promise<Served & { setHtml(html: string): void }> {
  let html = "<!doctype html><title>empty</title>";
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(html);
  });
  return { server, origin: await listen(server), setHtml: (h) => void (html = h) };
}

/* ---------- browser sessions with request/console recording ---------- */

interface Session {
  context: BrowserContext;
  requests: string[];
  blocked: string[];
  consoleErrors: string[];
  cspMessages: string[];
  pageErrors: string[];
}

async function newSession(
  browser: Browser,
  allowed: readonly string[],
  opts: { block?: boolean; viewport?: { width: number; height: number }; appOrigin?: string } = {},
): Promise<Session> {
  const context = await browser.newContext({ viewport: opts.viewport ?? { width: 1100, height: 900 } });
  context.setDefaultTimeout(STEP_TIMEOUT);
  // tsx compiles with keepNames; page.evaluate callbacks need the helper it references.
  await context.addInitScript("globalThis.__name = globalThis.__name || ((f) => f);");
  if (opts.appOrigin !== undefined) {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: opts.appOrigin });
  }
  const s: Session = { context, requests: [], blocked: [], consoleErrors: [], cspMessages: [], pageErrors: [] };
  context.on("request", (r) => s.requests.push(r.url()));
  if (opts.block === true) {
    await context.route("**/*", (route) => {
      let origin = "";
      try {
        origin = new URL(route.request().url()).origin;
      } catch {
        origin = "";
      }
      if (allowed.includes(origin)) return route.continue();
      s.blocked.push(route.request().url());
      return route.abort("blockedbyclient");
    });
  }
  const watch = (page: Page): void => {
    page.on("console", (m) => {
      const text = m.text();
      if (/content security policy|refused to (apply|load|execute|connect|frame)/i.test(text)) s.cspMessages.push(text);
      if (m.type() === "error") s.consoleErrors.push(`${text} @ ${m.location().url}`);
    });
    page.on("pageerror", (e) => s.pageErrors.push(e.message));
  };
  context.on("page", watch);
  return s;
}

function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

function assertSessionClean(label: string, s: Session, allowed: readonly string[]): void {
  const foreign = s.requests.filter((u) => {
    const o = originOf(u);
    return o !== null && !allowed.includes(o);
  });
  check(`${label}: ${s.requests.length} requests, none to a non-app origin`, foreign.length === 0, foreign.slice(0, 5).join(", "));
  check(`${label}: no blocked/third-party attempts`, s.blocked.length === 0, s.blocked.slice(0, 5).join(", "));
  check(`${label}: no CSP violations in the console`, s.cspMessages.length === 0, s.cspMessages.slice(0, 3).join(" | "));
  check(`${label}: no console errors`, s.consoleErrors.length === 0, s.consoleErrors.slice(0, 3).join(" | "));
  check(`${label}: no uncaught page errors`, s.pageErrors.length === 0, s.pageErrors.slice(0, 3).join(" | "));
}

/* ---------- UI driving ---------- */

type Scope = Page | FrameLocator;

function captureHtml(fx: Fixture): string {
  return readFileSync(join(CAPTURES, fx.captureFile), "utf8");
}

async function pasteText(page: Page, target: Locator, text: string): Promise<void> {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await target.focus();
  await page.keyboard.press("Control+V");
}

async function dropFile(target: Locator, name: string, text: string): Promise<void> {
  await target.evaluate(
    (el, args) => {
      const dt = new DataTransfer();
      dt.items.add(new File([args.text], args.name, { type: "text/html" }));
      el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    },
    { name, text },
  );
}

/** Paste the embed, look up, press Recover, and hand over the capture. Returns the lesson panel. */
async function recoverInApp(
  page: Page,
  appUrl: string,
  fx: Fixture,
  how: "paste" | "drop",
): Promise<Locator | undefined> {
  await page.goto(appUrl);
  await openPaste(page);
  const paste = page.locator("#paste-input");
  await paste.fill(`Intro text\n<iframe src="${fx.originalUrl}" width="600"></iframe>\nMore text`);
  await page.locator("#paste-submit").click();

  const row = page.locator(".result-row");
  await row.first().waitFor();
  const badge = await row.first().locator(".status-word").textContent();
  const rowText = (await row.first().textContent()) ?? "";
  if (!check(`${fx.name}: lookup shows exactly one status "recoverable"`, (await row.count()) === 1 && badge === "recoverable", `rows=${await row.count()} badge=${badge}`)) {
    return undefined;
  }
  check(`${fx.name}: result row shows the id and type`, rowText.includes(fx.id) && rowText.includes(fx.type), rowText.slice(0, 120));

  await page.getByRole("button", { name: `Recover this lesson: ${fx.id}` }).click();
  const panel = page.locator(".lesson-panel");
  await panel.waitFor();
  const area = panel.locator(".drop-zone textarea");
  const html = captureHtml(fx);
  if (how === "paste") await pasteText(page, area, html);
  else await dropFile(panel.locator(".drop-zone"), `${fx.name}.html`, html);
  return panel;
}

async function textOf(loc: Locator): Promise<string> {
  return (await loc.evaluate((e) => e.textContent ?? "")) ?? "";
}

async function canvasHasPixels(turtle: Locator): Promise<{ canvases: number; drawn: number }> {
  return turtle.evaluate((root) => {
    const canvases = Array.from(root.querySelectorAll("canvas"));
    let drawn = 0;
    for (const c of canvases) {
      const ctx = c.getContext("2d");
      if (ctx === null || c.width === 0 || c.height === 0) continue;
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < data.length; i += 4) {
        if ((data[i] ?? 0) !== 0) {
          drawn++;
          break;
        }
      }
    }
    return { canvases: canvases.length, drawn };
  });
}

/** Waits for the runner to have loaded the lesson, then runs it and asserts per fixture. */
async function exerciseRunner(scope: Scope, probe: Page, fx: Fixture, label: string): Promise<void> {
  const tag = `${label} ${fx.name}`;
  const title = scope.locator("#lesson-title");
  await scope.locator("#run:not([disabled])").waitFor();
  const t = await textOf(title);
  check(`${tag}: runner mounted the lesson "${fx.lesson.name}"`, t === fx.lesson.name, `title=${t}`);

  const runState = scope.locator("#run-state");
  const output = scope.locator("#output");

  if (fx.expectedRun === "never-ends") {
    await scope.locator("#run").click();
    await runState.filter({ hasText: /^Running, press Stop to end$/ }).waitFor();
    await probe.waitForTimeout(700); // let the loop spin
    // Time from the Stop click input (Event.timeStamp) to the "Stopped" text, measured inside the runner
    // document so Playwright's own actionability round trips are not counted.
    await scope.locator("#stop").evaluate((btn) => {
      const w = window as unknown as { __stopTiming?: { click?: number; stopped?: number } };
      const timing: { click?: number; stopped?: number } = (w.__stopTiming = {});
      // Event.timeStamp is when the browser received the input, so main-thread queueing
      // behind a busy script counts toward the measured Stop latency.
      btn.addEventListener("click", (ev) => void (timing.click = ev.timeStamp), { capture: true });
      const state = document.getElementById("run-state");
      if (state === null) return;
      new MutationObserver(() => {
        if (state.textContent === "Stopped" && timing.stopped === undefined) timing.stopped = performance.now();
      }).observe(state, { childList: true, characterData: true, subtree: true });
    });
    const t0 = Date.now();
    await scope.locator("#stop").click();
    await runState.filter({ hasText: /^Stopped$/ }).waitFor({ timeout: RUNNER_STOP_TIMEOUT_MS + 5000 });
    const outer = Date.now() - t0;
    const timing = await scope.locator("#stop").evaluate(() => (window as unknown as { __stopTiming: { click?: number; stopped?: number } }).__stopTiming);
    const inner = timing.click !== undefined && timing.stopped !== undefined ? Math.round(timing.stopped - timing.click) : -1;
    check(
      `${tag}: Stop ends the infinite loop within ${RUNNER_STOP_TIMEOUT_MS} ms (click input to "Stopped" ${inner} ms; Playwright click+wait ${outer} ms)`,
      inner >= 0 && inner <= RUNNER_STOP_TIMEOUT_MS,
    );
    const o = await textOf(output);
    check(`${tag}: output says [stopped]`, o.includes("[stopped]"), o);
    check(`${tag}: Run is enabled again after Stop`, await scope.locator("#run").isEnabled());
    // The embedding page must stay responsive.
    const t1 = Date.now();
    await probe.evaluate(() => 1 + 1);
    const ping = Date.now() - t1;
    check(`${tag}: page stays responsive after Stop (round trip ${ping} ms)`, ping < 1000);
    return;
  }

  await scope.locator("#run").click();

  if (fx.inputs !== undefined) {
    for (const line of fx.inputs) {
      const field = scope.locator(".input-prompt input");
      await field.waitFor();
      await field.fill(line);
      await field.press("Enter");
    }
  }

  if (fx.expectedRun === "import-error") {
    await runState.filter({ hasText: /Stopped by an error/ }).waitFor();
    const o = await textOf(output);
    const mod = fx.missingModule ?? "";
    check(`${tag}: import error names "${mod}"`, o.includes(`"${mod}"`) && /ImportError|ModuleNotFoundError/.test(o), o);
    check(
      `${tag}: import error states it comes from the browser runtime, not the lesson`,
      o.includes("This failure comes from the browser runtime") && o.includes("isn't a problem with the lesson copy"),
      o,
    );
    return;
  }

  await runState.filter({ hasText: /^(Finished|Stopped by an error)$/ }).waitFor();
  const o = await textOf(output);
  const finalState = await textOf(runState);
  check(`${tag}: run finished without error (state "${finalState}")`, finalState === "Finished", o);
  if (fx.expectedRun === "output") {
    check(`${tag}: stdout is exactly as expected`, o === fx.expectedOutput, `got ${JSON.stringify(o)} want ${JSON.stringify(fx.expectedOutput)}`);
  } else if (fx.expectedRun === "turtle") {
    const px = await canvasHasPixels(scope.locator("#turtle"));
    check(`${tag}: turtle canvas exists and has drawn pixels (${px.drawn}/${px.canvases} canvases non-blank)`, px.canvases > 0 && px.drawn > 0);
  }
}

/* ---------- scenario: every fixture through the real UI ---------- */

interface Recovered {
  fx: Fixture;
  url: string;
  snippet: string;
}

async function appScenario(browser: Browser, appOrigin: string): Promise<Recovered[]> {
  group("App flow with the Manual adapter, one lesson per fixture");
  const s = await newSession(browser, [appOrigin], { appOrigin });
  const recovered: Recovered[] = [];

  for (const fx of FIXTURES) {
    const how = fx.name === "multi-file-lesson" ? "drop" : "paste";
    const page = await s.context.newPage();
    await step(`${fx.name}: app flow`, async () => {
      const panel = await recoverInApp(page, `${appOrigin}/`, fx, how);
      if (panel === undefined) return;

      if (fx.expectedExtraction !== "ok") {
        const alert = panel.locator("[role=alert]");
        await alert.first().waitFor();
        const text = (await alert.first().textContent()) ?? "";
        const phrase = fx.expectedExtraction === "truncated-input" ? "error: truncated input" : "error: no lesson object";
        check(`${fx.name}: plain extraction error shown (${phrase})`, text.includes(phrase), text);
        check(`${fx.name}: no runner and no replacement offered`, (await panel.locator("iframe").count()) === 0 && (await panel.locator(".replacement textarea").count()) === 0);
        return;
      }

      const frame = panel.frameLocator("iframe");
      await panel.locator("iframe").waitFor();
      check(`${fx.name}: lesson mounted via ${how}`, true);
      const sandbox = await panel.locator("iframe").getAttribute("sandbox");
      check(`${fx.name}: runner frame sandbox is exactly "allow-scripts"`, sandbox === "allow-scripts", String(sandbox));
      const prov = (await panel.locator(".provenance").textContent()) ?? "";
      check(
        `${fx.name}: provenance shows source statement, capture date and Wayback link`,
        prov.includes("archived copy by its original author") &&
          prov.includes("web.archive.org/web/" + fx.timestamp + "id_/") &&
          /\d{4}/.test(prov),
        prov.slice(0, 200),
      );
      await exerciseRunner(frame, page, fx, "app frame");

      const url = await panel.locator('textarea[id$="-replacement-url"]').inputValue();
      const snippet = await panel.locator('textarea[id$="-replacement-snippet"]').inputValue();
      check(`${fx.name}: Replacement_URL shown`, url.startsWith(`${appOrigin}/runner.html#`), url.slice(0, 80));
      check(`${fx.name}: snippet shown with sandbox="allow-scripts"`, snippet.startsWith("<iframe ") && snippet.includes('sandbox="allow-scripts"'), snippet.slice(0, 120));
      recovered.push({ fx, url, snippet });
    });
    await page.close();
  }
  assertSessionClean("app flow", s, [appOrigin]);
  await s.context.close();
  return recovered;
}

/* ---------- scenario: replacement URL in a fresh, offline context ---------- */

async function replacementScenario(browser: Browser, appOrigin: string, recovered: Recovered[]): Promise<void> {
  group("Replacement_URL in a fresh context, network blocked except the app origin");
  const s = await newSession(browser, [appOrigin], { block: true });
  for (const r of recovered) {
    const page = await s.context.newPage();
    await step(`${r.fx.name}: replacement URL`, async () => {
      await page.goto(r.url);
      await exerciseRunner(page, page, r.fx, "replacement URL");
    });
    await page.close();
  }
  assertSessionClean("replacement URL", s, [appOrigin]);
  await s.context.close();
}

/* ---------- scenario: iframe snippet in a page on another origin ---------- */

async function snippetScenario(browser: Browser, appOrigin: string, recovered: Recovered[]): Promise<void> {
  group('Iframe snippet inside a page on a different origin (sandbox="allow-scripts")');
  const host = await serveHostPage();
  const s = await newSession(browser, [appOrigin, host.origin]);
  for (const r of recovered) {
    const page = await s.context.newPage();
    await step(`${r.fx.name}: snippet`, async () => {
      host.setHtml(`<!doctype html><meta charset="utf-8"><title>teacher page</title><h1>Teacher page</h1>${r.snippet}`);
      await page.goto(host.origin + "/");
      check(`${r.fx.name}: host page origin differs from app origin`, new URL(page.url()).origin !== appOrigin);
      const frame = page.frameLocator("iframe");
      await exerciseRunner(frame, page, r.fx, "snippet iframe");
    });
    await page.close();
  }
  assertSessionClean("snippet iframe", s, [appOrigin, host.origin]);
  await s.context.close();
  host.server.close();
}

/* ---------- scenario: served under a sub-path ---------- */

async function subPathScenario(browser: Browser, appOrigin: string): Promise<void> {
  group(`Served under the sub-path ${SUB_PATH}`);
  const s = await newSession(browser, [appOrigin], { appOrigin });
  const fx = FIXTURES.find((f) => f.name === "multi-file-lesson");
  if (fx === undefined) throw new Error("fixture multi-file-lesson missing");
  const page = await s.context.newPage();
  await step("sub-path flow", async () => {
    const panel = await recoverInApp(page, `${appOrigin}${SUB_PATH}`, fx, "paste");
    if (panel === undefined) return;
    await exerciseRunner(panel.frameLocator("iframe"), page, fx, "sub-path frame");
    const url = await panel.locator('textarea[id$="-replacement-url"]').inputValue();
    check("sub-path: Replacement_URL keeps the sub-path", url.startsWith(`${appOrigin}${SUB_PATH}runner.html#`), url.slice(0, 80));
    const p2 = await s.context.newPage();
    await p2.goto(url);
    await exerciseRunner(p2, p2, fx, "sub-path replacement");
  });
  assertSessionClean("sub-path", s, [appOrigin]);
  await s.context.close();
}

/* ---------- scenario: phone width and keyboard ---------- */

async function phoneScenario(browser: Browser, appOrigin: string, sample: Recovered | undefined): Promise<void> {
  group("Phone width 320x640 and keyboard order");
  const s = await newSession(browser, [appOrigin], { appOrigin, viewport: { width: 320, height: 640 } });
  const page = await s.context.newPage();

  async function overflow(label: string, p: Page): Promise<void> {
    const r = await p.evaluate(() => {
      const de = document.documentElement;
      const bad: string[] = [];
      const inScroller = (el: Element): boolean => {
        for (let a: Element | null = el.parentElement; a !== null && a !== de; a = a.parentElement) {
          const st = getComputedStyle(a);
          if (/(auto|scroll|hidden)/.test(st.overflowX)) return true;
        }
        return false;
      };
      for (const el of Array.from(document.body.querySelectorAll("*"))) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right > de.clientWidth + 1 && !inScroller(el)) {
          bad.push(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${(el.getAttribute("class") ?? "").split(" ")[0]} right=${Math.round(rect.right)}`);
        }
      }
      return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, bad: bad.slice(0, 6) };
    });
    check(`${label}: document does not scroll horizontally (scrollWidth ${r.scrollWidth} <= ${r.clientWidth})`, r.scrollWidth <= r.clientWidth, r.bad.join("; "));
    check(`${label}: no element sticks out of the viewport outside a scroll container`, r.bad.length === 0, r.bad.join("; "));
  }

  async function activeDescription(p: Page): Promise<string> {
    return p.evaluate(() => {
      const a = document.activeElement;
      if (a === null || a === document.body) return "body";
      const name = a.getAttribute("aria-label") ?? a.textContent?.trim().slice(0, 40) ?? "";
      return `${a.tagName.toLowerCase()}${a.id ? "#" + a.id : ""}|${name}`;
    });
  }

  await step("phone empty state", async () => {
    await page.goto(`${appOrigin}/`);
    await overflow("empty state", page);

    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      seen.push(await activeDescription(page));
    }
    check("Tab order starts with the skip link", seen[0]?.startsWith("a|Skip to main content") === true, seen.join(" > "));
    check("Tab order then reaches the one primary action", seen[1]?.startsWith("button#first-run-start") === true, seen.join(" > "));
    check('Tab order then reaches "Paste your own embeds"', seen[2]?.startsWith("button#own-embeds-toggle") === true, seen.join(" > "));
    check("Tab order then reaches the demonstration button", seen[3]?.startsWith("button#demo-start") === true, seen.join(" > "));
    await page.locator("#own-embeds-toggle").focus();
    await page.keyboard.press("Enter"); // opens the paste box
    check("the toggle opens the paste box and says so", (await page.locator("#paste-input").isVisible()) && (await page.locator("#own-embeds-toggle").getAttribute("aria-expanded")) === "true");
    // Back to the skip link: the next Shift+Tab from the first control lands on it.
    await page.locator("#first-run-start").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter"); // skip link
    const focusedMain = await page.evaluate(() => document.activeElement?.id);
    check("Skip link moves focus to #main", focusedMain === "main", String(focusedMain));
  });

  await step("phone results and lesson", async () => {
    await page.goto(`${appOrigin}/`);
    await openPaste(page);
    await page.locator("#paste-input").fill(FIXTURES.filter((f) => f.expectedExtraction === "ok").map((f) => f.originalUrl).join("\n"));
    await page.locator("#paste-submit").click();
    await page.locator(".result-row").first().waitFor();
    await overflow("results", page);

    // Keyboard reaches a Recover button without a mouse.
    await openPaste(page);
    await page.locator("#paste-input").focus();
    let reached = false;
    for (let i = 0; i < 12 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = (await activeDescription(page)).startsWith("button|Recover this lesson");
    }
    check("keyboard Tab reaches a 'Recover this lesson' button", reached);
    await page.keyboard.press("Enter");
    await page.locator(".lesson-panel").waitFor();
    const focusedHeading = await page.evaluate(() => document.activeElement?.tagName);
    check("opening a lesson moves focus to its heading", focusedHeading === "H3", String(focusedHeading));
    await overflow("lesson panel waiting for capture", page);

    if (sample !== undefined) {
      const panel = page.locator(".lesson-panel");
      await pasteText(page, panel.locator(".drop-zone textarea"), captureHtml(sample.fx));
      await panel.locator("iframe").waitFor();
      await panel.frameLocator("iframe").locator("#run:not([disabled])").waitFor();
      await overflow("lesson mounted", page);
    }
  });

  if (sample !== undefined) {
    await step("phone standalone runner", async () => {
      const p2 = await s.context.newPage();
      await p2.goto(sample.url);
      await p2.locator("#run:not([disabled])").waitFor();
      await overflow("standalone runner", p2);

      // Tab reaches the controls without a mouse.
      let reachedRun = false;
      await p2.locator("body").click({ position: { x: 1, y: 1 } });
      for (let i = 0; i < 25 && !reachedRun; i++) {
        await p2.keyboard.press("Tab");
        reachedRun = (await activeDescription(p2)).startsWith("button#run|");
      }
      check("runner: keyboard Tab reaches the Run button", reachedRun);
      await p2.keyboard.press("Enter"); // activate Run from the keyboard
      await p2.locator("#run-state").filter({ hasText: /^Finished$/ }).waitFor();
      check("runner: Enter on the focused Run button runs the lesson", (await textOf(p2.locator("#output"))) === sample.fx.expectedOutput);
    });
  }
  assertSessionClean("phone", s, [appOrigin]);
  await s.context.close();
}


/* ---------- scenarios: first screen, real index, live check ---------- */

/** The one-click demonstration (Req 30.1-30.4, 30.9): no network beyond the page's own files. */
async function demoScenario(browser: Browser, origin: string): Promise<void> {
  group("Demonstration (no network, same pipeline, labelled)");
  const s = await newSession(browser, [origin], { block: true });
  const page = await s.context.newPage();
  await step("demonstration", async () => {
    await page.goto(`${origin}/`);
    const firstButtons = await page.locator("main button").evaluateAll((bs) => bs.map((b) => b.id));
    check("the real worksheet button comes before the demonstration button", firstButtons.indexOf("first-run-start") >= 0 && firstButtons.indexOf("first-run-start") < firstButtons.indexOf("demo-start"), firstButtons.join(","));
    const before = s.requests.length;
    const started = Date.now();
    await page.locator("#demo-start").click();
    await page.locator('#demo-stages-mount [data-stage="link"][data-state="done"]').waitFor({ timeout: 30_000 });
    await page.locator('#demo-stages-mount [data-stage="run"][data-state="done"]').waitFor({ timeout: 30_000 });
    const seconds = (Date.now() - started) / 1000;
    const states = await page.locator("#demo-stages-mount [data-stage]").evaluateAll((ls) => ls.map((l) => `${(l as HTMLElement).dataset.stage}=${(l as HTMLElement).dataset.state}`));
    check(`all six stages are done, in order (${seconds.toFixed(1)} s)`, states.join(",") === "parse=done,lookup=done,capture=done,extract=done,run=done,link=done", states.join(","));
    const during = s.requests.slice(before).map((u) => new URL(u).pathname);
    check("the demonstration reads only demo/ files and app assets, never the real index", during.some((p) => p.endsWith("/demo/capture.html")) && during.some((p) => p.includes("/demo/index/")) && !during.some((p) => /\/index\//.test(p) && !p.includes("/demo/index/")), during.join(" "));
    const runner = page.frameLocator("#demo-frame iframe");
    const drawn = (await runner.locator("#lesson-title").evaluate(
      `(() => { let n = 0; for (const c of document.querySelectorAll("#turtle canvas")) { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; } return n; })()`,
    )) as number;
    check("the turtle drawing has pixels", drawn > 500, `drawn=${drawn}`);
    check("the dead frame at the top is lit after the lesson loaded, and holds the Runner", (await page.locator("#demo-frame").getAttribute("data-state")) === "lit" && (await page.locator("#demo-frame iframe").count()) === 1);
    const text = ((await page.locator("#demo-section").textContent()) ?? "").replace(/\s+/g, " ");
    check("the result says it is a demonstration written for this project, not a recovered lesson", text.includes("The lesson was written for this project. It isn't a recovered lesson"));
    check("the demonstration never calls itself recovered or archived", !/recovered copy|archived copy by its original author/i.test(text), text.slice(0, 200));
    const link = await page.locator("#demo-mount .replacement textarea").first().inputValue();
    const p2 = await s.context.newPage();
    await p2.goto(link);
    await p2.locator("#prov-text").waitFor();
    const prov = (await p2.locator("#prov-text").textContent()) ?? "";
    check("its replacement link opens a Runner that says it is a demonstration", prov.includes("demonstration lesson written for this project") && !(await p2.locator("#prov-link").isVisible()), prov);
  });
  assertSessionClean("demonstration", s, [origin]);
  await s.context.close();

  const r = await newSession(browser, [origin], { block: true });
  const page3 = await r.context.newPage();
  await page3.emulateMedia({ reducedMotion: "reduce" });
  await step("demonstration, reduced motion", async () => {
    await page3.goto(`${origin}/`);
    const anim = await page3.locator(".tombstone").evaluate((e) => getComputedStyle(e, "::after").animationName);
    check("with reduced motion the dead-frame grain does not move", anim === "none", anim);
  });
  await r.context.close();
}

/** A pasted page is checked against the embed it was pasted for (Req 35), and the table reads well on a phone (Req 34.5). */
async function identityScenario(browser: Browser, appOrigin: string): Promise<void> {
  group("Identity check of a pasted page, exact lesson states, summary table");
  const s = await newSession(browser, [appOrigin], { appOrigin, block: true });
  const page = await s.context.newPage();
  const pageText = (fx: IdentityFixture): string => readFileSync(join(CAPTURES, fx.captureFile), "utf8");
  const lookUpAndOpen = async (ids: string, openId: string): Promise<Locator> => {
    await page.goto(`${appOrigin}/`);
    await openPaste(page);
    await page.locator("#paste-input").fill(ids);
    await page.locator("#paste-submit").click();
    await page.locator(".result-row").first().waitFor();
    await page.getByRole("button", { name: `Recover this lesson: ${openId}` }).click();
    const panel = page.locator(".lesson-panel").first();
    await panel.waitFor();
    return panel;
  };
  await step("identity: a page for another lesson", async () => {
    const panel = await lookUpAndOpen(IDENTITY_HOST.id, IDENTITY_HOST.id);
    await pasteText(page, panel.locator(".drop-zone textarea"), pageText(IDENTITY_OWN));
    const alert = panel.locator(".identity-notice [role=alert]");
    await alert.waitFor();
    const text = (await alert.textContent()) ?? "";
    check("mismatch: says which lesson the page is for", text.includes(`shortCode ${IDENTITY_OWN.id}`) && text.includes(IDENTITY_HOST.id), text);
    check("mismatch: not used for the selected embed (no runner, no replacement link, nothing marked read)",
      (await panel.locator("iframe").count()) === 0 && (await panel.locator('textarea[id$="-replacement-url"]').count()) === 0 &&
      ((await page.locator(".batch-summary").textContent()) ?? "").startsWith("0 of 1 read from a capture"), text);
    check("mismatch: no 'Use it anyway' offered for a page that is for another lesson", (await panel.getByRole("button", { name: "Use it anyway, unverified" }).count()) === 0);
    await panel.getByRole("button", { name: `Treat it as its own entry (${IDENTITY_OWN.id})` }).click();
    const own = page.locator(".result-row", { hasText: IDENTITY_OWN.id });
    await own.waitFor();
    const ownPanel = page.locator(`.lesson-panel:has(h3:has-text("Lesson ${IDENTITY_OWN.id}"))`);
    await ownPanel.locator("iframe").waitFor();
    check("own entry: the page is opened under its own ID, with a runner", (await ownPanel.locator("iframe").count()) === 1 && ((await ownPanel.locator("h3").textContent()) ?? "").includes(IDENTITY_OWN.id));
    const summary = (await page.locator(".batch-summary").textContent()) ?? "";
    check("own entry: summary counts 1 of 2 read from a capture, with a class, and never says revived", /^1 of 2 read from a capture \(1 runs here, 0 runs with notes, 0 can't run here\)$/.test(summary), summary);
    const rows = await page.locator(".batch-table tbody tr").allTextContents();
    check("own entry: the host embed stays not read, the own entry is read from a capture and runs here", rows.some((r) => r.includes(IDENTITY_HOST.id) && r.includes("Awaiting a capture")) && rows.some((r) => r.includes(IDENTITY_OWN.id) && r.includes("Read from a capture (1 file): runs here")), rows.join(" | "));
    // Phone width: the table is one block per embed with labels, and does not scroll sideways.
    await page.setViewportSize({ width: 390, height: 844 });
    const t = (await page.locator(".batch-table").evaluate(
      `(() => { const t = document.querySelector(".batch-table"); const tr = t.querySelector("tbody tr"); const cs = getComputedStyle(tr);
         return { trDisplay: cs.display, wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                  tableWidth: t.getBoundingClientRect().width, labels: [...tr.children].map((c) => c.dataset.label) }; })()`,
    )) as { trDisplay: string; wide: boolean; tableWidth: number; labels: string[] };
    check("at 390 px the table shows one labelled block per embed and the page does not scroll sideways", t.trDisplay === "block" && !t.wide && t.tableWidth <= 390 && t.labels.join(",") === "Reference,Type,Status,Lesson,Replacement link", JSON.stringify(t));
    await page.setViewportSize({ width: 1100, height: 900 });
  });
  await step("identity: a page with neither key", async () => {
    const panel = await lookUpAndOpen(IDENTITY_NONE.id, IDENTITY_NONE.id);
    await pasteText(page, panel.locator(".drop-zone textarea"), pageText(IDENTITY_NONE));
    const alert = panel.locator(".identity-notice [role=alert]");
    await alert.waitFor();
    check("no keys: says the page could not be matched, and nothing runs yet", ((await alert.textContent()) ?? "").includes("couldn't be matched") && (await panel.locator("iframe").count()) === 0);
    await panel.getByRole("button", { name: "Use it anyway, unverified" }).click();
    await panel.locator("iframe").waitFor();
    check("no keys: after the acknowledgement the lesson runs and carries 'identity not verified'", ((await panel.textContent()) ?? "").includes("Identity not verified"));
    const rows = await page.locator(".batch-table tbody tr").allTextContents();
    check("no keys: the table says identity not verified", rows.some((r) => r.includes("identity not verified")), rows.join(" | "));
  });
  await step("identity: a 24-character ID is matched with the page's id", async () => {
    const panel = await lookUpAndOpen(IDENTITY_LONG.id, IDENTITY_LONG.id);
    await pasteText(page, panel.locator(".drop-zone textarea"), pageText(IDENTITY_LONG));
    await panel.locator("iframe").waitFor();
    const prov = (await panel.locator(".provenance").textContent()) ?? "";
    check("24 characters: matched by id, shown in the provenance", prov.includes("The page's id equals " + IDENTITY_LONG.id), prov.slice(0, 300));
  });
  assertSessionClean("identity", s, [appOrigin]);
  await s.context.close();
}

/** The demonstration happens in the dead frame, at both sizes (Req 36). */
async function demoFrameScenario(browser: Browser, origin: string): Promise<void> {
  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    group(`Demonstration frame at ${size.width}x${size.height}`);
    const s = await newSession(browser, [origin], { block: true, viewport: size });
    const page = await s.context.newPage();
    await step(`demonstration frame ${size.width}`, async () => {
      await page.goto(`${origin}/`);
      const frame = page.locator("#demo-frame");
      check('the frame that says "No signal" starts dead', (await frame.getAttribute("data-state")) === "dead" && ((await frame.textContent()) ?? "").includes("No signal"));
      await frame.evaluate(
        `(() => { window.__frameStates = [document.getElementById("demo-frame").dataset.state];
           new MutationObserver(() => window.__frameStates.push(document.getElementById("demo-frame").dataset.state))
             .observe(document.getElementById("demo-frame"), { attributes: true, attributeFilter: ["data-state"] }); })()`,
      );
      const finished = async (): Promise<void> => {
        await page.locator('#demo-stages-mount [data-stage="run"][data-state="done"]').waitFor({ timeout: 30_000 });
        await page.locator("#demo-frame[data-state=lit]").waitFor({ timeout: 10_000 });
        await page.waitForTimeout(900); // the lighting transition
      };
      await page.locator("#demo-start").click();
      await finished();
      const box = await frame.boundingBox();
      check(
        "after the demonstration the frame is in the viewport",
        box !== null && box.y >= -2 && box.y < size.height - 80 && box.width > size.width * 0.8,
        JSON.stringify({ box, size }),
      );
      check("the frame holds the Runner iframe and is lit", (await page.locator("#demo-frame iframe").count()) === 1 && (await frame.getAttribute("data-state")) === "lit");
      check('the "No signal" text is hidden once the frame is lit', !(await page.locator("#demo-frame .tomb-dead").isVisible()));
      check("the first screen gives the frame the full width while the demonstration is shown", (await page.locator("#first-screen").getAttribute("data-demo")) === "on");
      check("the stage list, the notice and the replacement come after the frame", await page.evaluate(
        `(() => { const f = document.getElementById("demo-frame"), s = document.getElementById("demo-stages-mount");
           return !!(f.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING); })()`,
      ) as boolean);
      const runner = page.frameLocator("#demo-frame iframe");
      const drawn = (await runner.locator("#lesson-title").evaluate(
        `(() => { let n = 0; for (const c of document.querySelectorAll("#turtle canvas")) { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; } return n; })()`,
      )) as number;
      check("the drawing in the frame has pixels", drawn > 500, `drawn=${drawn}`);
      await page.locator("#demo-start").click();
      await finished();
      // The Runner reports several states; collapse repeats of the same value.
      const states = ((await page.evaluate("window.__frameStates")) as string[]).filter((v, i, a) => i === 0 || v !== a[i - 1]);
      check("starting it again sends the same frame back to dead and lights it again", states.join(",") === "dead,lit,dead,lit", states.join(","));
    });
    assertSessionClean(`demonstration frame ${size.width}`, s, [origin]);
    await s.context.close();
  }
}

async function firstScreenScenario(browser: Browser, origin: string): Promise<void> {
  group("First screen wording");
  const s = await newSession(browser, [origin]);
  const page = await s.context.newPage();
  await step("first screen", async () => {
    await page.goto(`${origin}/`);
    const body = (await page.locator("main").textContent()) ?? "";
    check("the page states no recovery rate for embeds in general (Req 26)", !/most (dead )?embeds|can(no|')t be recovered|were not kept|60 embed IDs|9 of those 41/i.test(body), body.slice(0, 400));
    const note = (await page.locator("#live-check-note").textContent()) ?? "";
    check(
      "the paste box says the live check is the only third-party request, naming archive.org",
      note.includes("archive.org") && note.includes("only third-party request"),
      note,
    );
    const csp = (await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content")) ?? "";
    const connect = csp.split("; ").find((d) => d.startsWith("connect-src")) ?? "";
    check("page CSP connect-src is the app and https://archive.org only", connect === "connect-src 'self' https://archive.org", connect);
    // Req 59.6: this build has no proxy, so the one press shows the bundled demonstration and says so.
    await page.locator("#first-run-start").click();
    await page.locator("#first-run-status").getByText(/bundled demonstration/).waitFor({ timeout: 30_000 });
    const said = (await page.locator("#first-run-status").textContent()) ?? "";
    check("with no proxy the page says the demonstration is showing, and that it was written for this project", /no proxy/.test(said) && /written for this project/.test(said), said);
    await page.locator('#demo-stages-mount [data-stage="run"][data-state="done"]').waitFor({ timeout: 30_000 });
    check("the demonstration ran in the first screen's frame", (await page.locator("#demo-frame[data-state=lit] iframe").count()) === 1);
    check("a control offers the real worksheet again", ((await page.locator("#first-run-start").textContent()) ?? "") === "Try the real worksheet again");
  });
  assertSessionClean("first screen", s, [origin]);
  await s.context.close();
}

/** An ID taken from the built index, so the check follows the index that ships. */
function indexedId(prefix: string): { id: string; type: string; timestamp: string; url: string } | undefined {
  const text = readFileSync(join(DIST, "index", `${prefix}.json`), "utf8");
  const tuple = (JSON.parse(text) as [string, string, string, string, number][])[0];
  return tuple === undefined ? undefined : { id: tuple[0], type: tuple[1], timestamp: tuple[2], url: tuple[3] };
}

async function realIndexScenario(browser: Browser, origin: string): Promise<void> {
  group("Lookup in the built index (status only; no lesson is fetched or stored)");
  const manifest = JSON.parse(readFileSync(join(DIST, "index", "manifest.json"), "utf8")) as { entryCount: number; complete?: boolean; shardPrefixes: string[] };
  check(`built index has entries (${manifest.entryCount})`, manifest.entryCount > 0);
  const hit = indexedId("00");
  if (hit === undefined) {
    check("shard 00 has an entry to look up", false);
    return;
  }
  const s = await newSession(browser, [origin]);
  const page = await s.context.newPage();
  await step("real index lookup", async () => {
    await page.goto(`${origin}/`);
    await openPaste(page);
    await page.locator("#paste-input").fill(`<iframe src="${hit.url}"></iframe>`);
    await page.locator("#paste-submit").click();
    const row = page.locator(".result-row");
    await row.first().waitFor();
    const badge = (await row.first().locator(".status-word").textContent()) ?? "";
    const note = (await row.first().locator(".result-note").textContent()) ?? "";
    check(`indexed ID ${hit.id} (${hit.type}, ${hit.timestamp.slice(0, 8)}) shows exactly one status: recoverable`, (await row.count()) === 1 && badge === "recoverable", `rows=${await row.count()} badge=${badge}`);
    check("the note says an archived capture exists in the index and has not been retrieved", note.includes("exists in the index") && note.includes("been retrieved"), note);
    check("the capture date shown is the indexed one", ((await row.first().textContent()) ?? "").includes(`${hit.timestamp.slice(0, 4)}-${hit.timestamp.slice(4, 6)}-${hit.timestamp.slice(6, 8)}`));
    const urls = s.requests;
    check("no live check was made for an indexed ID", !urls.some((u) => u.includes("archive.org")), urls.filter((u) => u.includes("archive.org")).join(", "));
    check("only the shard needed was requested, and no CDX request", urls.filter((u) => u.includes("/index/")).every((u) => /\/index\/(manifest|[0-9a-f]{2})\.json$/.test(u)) && !urls.some((u) => u.includes("cdx")));
  });
  assertSessionClean("real index lookup", s, [origin]);
  await s.context.close();

  // The sample button: its indexed IDs resolve against the built index.
  const s2 = await newSession(browser, [origin], { block: false });
  const p2 = await s2.context.newPage();
  await p2.route("https://archive.org/wayback/available**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ archived_snapshots: {} }) }));
  await step("sample button", async () => {
    await p2.goto(`${origin}/`);
    await openPaste(p2);
    await p2.locator("#paste-sample").click();
    await p2.locator(".result-row").first().waitFor();
    await p2.locator(".result-row .status-word").nth(2).waitFor();
    const badges = await p2.locator(".result-row .status-word").allTextContents();
    check(`sample shows recoverable for its indexed IDs and one more status for the made-up one (${badges.join(", ")})`, badges.filter((b) => b === "recoverable").length >= 2 && badges.length >= 3, badges.join(","));
  });
  await s2.context.close();
}

type Answer = { kind: "json"; body: unknown } | { kind: "abort" } | { kind: "status"; status: number };

async function liveCheckScenario(browser: Browser, origin: string): Promise<void> {
  group("Live check wording, with the archive's answer mocked");
  const MISS_A = "deadbeef01";
  const MISS_B = "deadbeef02";
  const MISS_C = "deadbeef03";
  const MISS_D = "deadbeef04";
  const idsInIndex = (id: string): boolean => {
    try {
      return readFileSync(join(DIST, "index", `${id.slice(0, 2)}.json`), "utf8").includes(`"${id}"`);
    } catch {
      return false;
    }
  };
  check("the made-up IDs are not in the built index", ![MISS_A, MISS_B, MISS_C, MISS_D].some(idsInIndex));

  const answers: Record<string, Answer> = {
    [MISS_A]: {
      kind: "json",
      body: { archived_snapshots: { closest: { status: "200", available: true, timestamp: "20230607045248", url: `http://web.archive.org/web/20230607045248/https://trinket.io/embed/python/${MISS_A}` } } },
    },
    [MISS_B]: { kind: "json", body: { archived_snapshots: {} } },
    [MISS_C]: { kind: "abort" },
    [MISS_D]: { kind: "json", body: { archived_snapshots: {}, error: { code: "timeout", message: "client timeout at 5.0 seconds" } } },
  };
  const s = await newSession(browser, [origin]);
  const asked: string[] = [];
  await s.context.route("https://archive.org/wayback/available**", (route) => {
    const u = new URL(route.request().url());
    asked.push(u.href);
    const target = u.searchParams.get("url") ?? "";
    const id = Object.keys(answers).find((k) => target.endsWith(`/${k}`));
    const a = id === undefined ? undefined : answers[id];
    if (a === undefined) return route.fulfill({ status: 500, body: "unexpected" });
    if (a.kind === "abort") return route.abort("failed");
    if (a.kind === "status") return route.fulfill({ status: a.status, body: "" });
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(a.body) });
  });
  const page = await s.context.newPage();
  await step("live check results", async () => {
    await page.goto(`${origin}/`);
    await openPaste(page);
    await page.locator("#paste-input").fill([MISS_A, MISS_B, MISS_C, MISS_D].map((i) => `https://trinket.io/embed/python/${i}`).join("\n"));
    await page.locator("#paste-submit").click();
    await page.locator(".result-row").nth(3).waitFor();
    const row = (id: string) => page.locator(".result-row", { hasText: id });
    const badge = async (id: string) => (await row(id).locator(".status-word").textContent()) ?? "";
    const note = async (id: string) => (await row(id).locator(".result-note").textContent()) ?? "";

    check("found by live check: status recoverable", (await badge(MISS_A)) === "recoverable", await badge(MISS_A));
    const nA = await note(MISS_A);
    check("found by live check: wording says found by live check and not in the shipped index", nA.includes("Found by live check") && nA.includes("isn't in our shipped index"), nA);
    check("found by live check: a Recover button is offered", (await row(MISS_A).getByRole("button", { name: `Recover this lesson: ${MISS_A}` }).count()) === 1);

    check("nothing found: status not captured", (await badge(MISS_B)) === "not captured", await badge(MISS_B));
    const nB = await note(MISS_B);
    check(
      "nothing found: says not in our index, live check found nothing, misses query-string captures, and is not proof",
      nB.includes("Not in our index, and the live check found nothing.") && nB.includes("query string") && nB.includes("isn't proof that no capture exists"),
      nB,
    );
    check("nothing found: never says no archived copy exists", !/no archived copy (was found|exists)/i.test(nB));

    for (const id of [MISS_C, MISS_D]) {
      check(`live check unavailable (${id === MISS_C ? "request fails" : "archive reports an error"}): status lookup unavailable`, (await badge(id)) === "lookup unavailable", await badge(id));
      const n = await note(id);
      check("live check unavailable: says it could not be completed and we do not know", n.includes("the live check couldn't be completed") && n.includes("We don't know whether a capture exists"), n);
      check("live check unavailable: does not say not captured", !/not captured/i.test(n));
    }
    const summary = (await page.locator("#results-mount .hint").first().textContent()) ?? "";
    check("summary counts one recoverable, one not captured, two lookup unavailable", /1 recoverable, 1 not captured, 2 lookup unavailable/.test(summary), summary);

    check("every live request went to https://archive.org/wayback/available only", asked.length > 0 && asked.every((u) => u.startsWith("https://archive.org/wayback/available?")), asked.join(", "));
    const foreign = s.requests.filter((u) => {
      const o = originOf(u);
      return o !== null && o !== origin && o !== "https://archive.org";
    });
    check("no other third-party request was made", foreign.length === 0, foreign.join(", "));
  });
  await s.context.close();

  // A partial index is said so.
  const s2 = await newSession(browser, [origin]);
  const p2 = await s2.context.newPage();
  await s2.context.route("https://archive.org/wayback/available**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ archived_snapshots: {} }) }));
  await p2.route("**/index/manifest.json", async (route) => {
    const res = await route.fetch();
    const m = (await res.json()) as Record<string, unknown>;
    await route.fulfill({ response: res, json: { ...m, complete: false, missing: ["html: page 1 (last status 502)"] } });
  });
  await step("partial index notice", async () => {
    await p2.goto(`${origin}/`);
    await openPaste(p2);
    await p2.locator("#paste-input").fill(`https://trinket.io/embed/python/${MISS_B}`);
    await p2.locator("#paste-submit").click();
    await p2.locator(".result-row").first().waitFor();
    const notice = p2.locator("#index-notice");
    const text = (await notice.textContent()) ?? "";
    check("a partial index is announced and names what is missing", (await notice.isVisible()) && text.includes("partial") && text.includes("html: page 1 (last status 502)"), text);
    check("the miss text also names the partial index", ((await p2.locator(".result-note").first().textContent()) ?? "").includes("The shipped index is partial"));
  });
  await s2.context.close();
}

/* ---------- the manual step: every input kind, every wrong input, the platform's keys, the bookmark ---------- */

async function dropBytes(target: Locator, name: string, bytes: number[], type = "application/octet-stream"): Promise<void> {
  await target.evaluate(
    (el, args) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(args.bytes)], args.name, { type: args.type }));
      el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    },
    { name, bytes, type },
  );
}

async function dropLink(target: Locator, url: string): Promise<void> {
  await target.evaluate((el, u) => {
    const dt = new DataTransfer();
    dt.setData("text/uri-list", u);
    dt.setData("text/plain", u);
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, url);
}

const ENC = new TextEncoder();
const CAPTURE_LOCATION = "https://web.archive.org/web/20200102030405id_/";

async function manualInputScenario(browser: Browser, appOrigin: string): Promise<void> {
  group("The manual step: accepted inputs, wrong inputs, keys per platform");
  const fx = FIXTURES.find((f) => f.name === "print-lesson")!;
  const html = captureHtml(fx);
  const location = CAPTURE_LOCATION + fx.originalUrl;
  const s = await newSession(browser, [appOrigin], { appOrigin, block: true });
  const page = await s.context.newPage();
  const open = async (): Promise<Locator> => {
    await page.goto(`${appOrigin}/`);
    await openPaste(page);
    await page.locator("#paste-input").fill(fx.originalUrl);
    await page.locator("#paste-submit").click();
    await page.locator(".result-row").first().waitFor();
    await page.getByRole("button", { name: `Recover this lesson: ${fx.id}` }).click();
    const panel = page.locator(".lesson-panel").first();
    await panel.waitFor();
    return panel;
  };
  const lessonRead = async (panel: Locator): Promise<boolean> => {
    try {
      await panel.getByText(/Lesson found:/).waitFor({ timeout: 8000 });
      return true;
    } catch {
      return false;
    }
  };
  const alertText = async (panel: Locator): Promise<string> => {
    try {
      await panel.locator("[role=alert]").first().waitFor({ timeout: 8000 });
      return (await panel.locator("[role=alert]").first().textContent()) ?? "";
    } catch {
      return "";
    }
  };

  // Accepted kinds. Each one gives the same lesson as the pasted source.
  const accepted: { name: string; how: (panel: Locator) => Promise<void> }[] = [
    { name: "page source pasted", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), html) },
    { name: "saved .html dropped", how: (p) => dropFile(p.locator(".drop-zone"), "page.html", html) },
    { name: "saved .html chosen with the file chooser", how: (p) => p.locator("input[type=file]").setInputFiles({ name: "page.html", mimeType: "text/html", buffer: Buffer.from(html) }) },
    { name: ".mhtml (quoted-printable) dropped", how: (p) => dropBytes(p.locator(".drop-zone"), "page.mhtml", [...ENC.encode(savedPageWriters.mhtml(html, location))]) },
    { name: ".mhtml (base64) chosen", how: (p) => p.locator("input[type=file]").setInputFiles({ name: "page.mhtml", mimeType: "multipart/related", buffer: Buffer.from(savedPageWriters.mhtml(html, location, "base64")) }) },
    { name: ".mhtml text pasted", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), savedPageWriters.mhtml(html, location)) },
    { name: ".webarchive (XML property list) dropped", how: (p) => dropBytes(p.locator(".drop-zone"), "page.webarchive", [...ENC.encode(savedPageWriters.webarchiveXml(html, location))]) },
    { name: ".webarchive (binary property list) dropped", how: (p) => dropBytes(p.locator(".drop-zone"), "page.webarchive", [...savedPageWriters.webarchiveBinary(html, location)]) },
    { name: ".webarchive (binary) chosen", how: (p) => p.locator("input[type=file]").setInputFiles({ name: "page.webarchive", mimeType: "application/x-webarchive", buffer: Buffer.from(savedPageWriters.webarchiveBinary(html, location)) }) },
    { name: "rendered page text that still holds the lesson object", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), html.replace(/<[^>]+>/g, "")) },
    { name: "the archive's toolbar version (read, with a note)", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), html.replace("</head>", '<script src="https://web-static.archive.org/_static/js/bundle-playback.js"></script></head>')) },
  ];
  for (const a of accepted) {
    await step(`input: ${a.name}`, async () => {
      const panel = await open();
      await a.how(panel);
      const ok = await lessonRead(panel);
      const text = (await panel.textContent()) ?? "";
      check(`input: ${a.name} gives the lesson`, ok && text.includes(`Lesson found: ${fx.lesson.name}`), text.slice(0, 160));
      if (a.name.startsWith("the archive's toolbar")) check("input: toolbar version says the archive rewrote addresses", text.includes("toolbar version of the page") && text.includes("rewrote some web addresses"), text.slice(0, 200));
      else check(`input: ${a.name} adds no toolbar note`, !text.includes("toolbar version of the page"));
    });
  }

  // Wrong kinds: each says which it is, runs nothing, makes no replacement link.
  const wrong: { name: string; how: (panel: Locator) => Promise<void>; says: string }[] = [
    { name: "a dropped capture link", how: (p) => dropLink(p.locator(".drop-zone"), fx.originalUrl.replace("https://trinket.io", "https://web.archive.org/web/20200102030405id_/https://trinket.io")), says: "address of the capture" },
    { name: "a pasted capture link", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), location), says: "address of the capture" },
    { name: "Trinket's shutdown notice", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), "<html><body><h1>Trinket embed notice</h1><p>This Trinket is no longer available</p><p>Trinket shut down on August 31, 2026.</p></body></html>"), says: "shutdown notice" },
    { name: "the archive's not-archived page", how: (p) => dropFile(p.locator(".drop-zone"), "x.html", '<html><body><p class="error-text">Wayback Machine has not archived that URL.</p></body></html>'), says: "\"not archived\" page" },
    { name: "rendered text with no lesson", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), "Run\nmain.py\nA lesson player with nothing in it"), says: "text of the page as it looks" },
    { name: "a page with no lesson", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), "<!DOCTYPE html><html><head></head><body><div>player</div></body></html>"), says: "no lesson in it" },
    { name: "an MHTML file whose scripts were left out", how: (p) => dropBytes(p.locator(".drop-zone"), "saved.mhtml", [...ENC.encode(savedPageWriters.mhtml("<!DOCTYPE html><html><body><p>player</p></body></html>", location))]), says: "leave the page's scripts out" },
    { name: "the toolbar version with no lesson", how: (p) => pasteText(page, p.locator(".drop-zone textarea"), '<html><head><script src="https://web-static.archive.org/_static/js/bundle-playback.js"></script></head><body></body></html>'), says: "toolbar version" },
    { name: "an empty file", how: (p) => dropBytes(p.locator(".drop-zone"), "empty.html", []), says: "Nothing to read" },
  ];
  for (const w of wrong) {
    await step(`wrong input: ${w.name}`, async () => {
      const panel = await open();
      await w.how(panel);
      let message = await alertText(panel);
      if (message === "") message = (await panel.locator(".drop-zone + [role=status]").textContent()) ?? "";
      const text = (await panel.textContent()) ?? "";
      check(`wrong input: ${w.name} is named`, message.includes(w.says) || text.includes(w.says), (message || text).slice(0, 200));
      check(`wrong input: ${w.name} runs nothing and makes no link`, !text.includes("Lesson found:") && (await panel.locator("iframe").count()) === 0 && (await panel.locator(".replacement").count()) === 0);
      if (w.name.includes("link")) check(`wrong input: ${w.name} shows the steps again`, message.includes("Steps: open the capture link above"), message.slice(0, 300));
    });
  }
  assertSessionClean("manual inputs", s, [appOrigin]);

  // Keys per platform, and the phone routes.
  const platforms: { name: string; ua: string; mobile: boolean; has: string[]; hasNot: string[] }[] = [
    { name: "Chrome on Windows", ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", mobile: false, has: ["Press Ctrl+U", "Ctrl+A and Ctrl+C", "Webpage, HTML only"], hasNot: ["Cmd+Option+U"] },
    { name: "Chrome on a Mac", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", mobile: false, has: ["Press Cmd+Option+U", "Cmd+A and Cmd+C"], hasNot: ["Press Ctrl+U"] },
    { name: "Firefox on a Mac", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:130.0) Gecko/20100101 Firefox/130.0", mobile: false, has: ["Press Cmd+U "], hasNot: ["Cmd+Option+U"] },
    { name: "Safari on a Mac", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", mobile: false, has: ["Cmd+Option+U", "Develop menu"], hasNot: [] },
    { name: "Safari on an iPhone", ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", mobile: true, has: ["no view source", "Web Archive", "saved-file route", "hasn't been tested on a phone"], hasNot: ["Ctrl+U"] },
    { name: "Chrome on Android", ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", mobile: true, has: ["view-source:", "Download page", "hasn't been tested on a phone"], hasNot: ["Ctrl+U"] },
  ];
  for (const p of platforms) {
    await step(`keys: ${p.name}`, async () => {
      const ctx = await browser.newContext({ userAgent: p.ua, isMobile: p.mobile, hasTouch: p.mobile, viewport: p.mobile ? { width: 390, height: 844 } : { width: 1100, height: 900 } });
      await ctx.addInitScript("globalThis.__name = globalThis.__name || ((f) => f);");
      await ctx.route("**/*", (route) => (route.request().url().startsWith(appOrigin) ? route.continue() : route.abort("blockedbyclient")));
      const pg = await ctx.newPage();
      await pg.goto(`${appOrigin}/`);
      await openPaste(pg);
      await pg.locator("#paste-input").fill(fx.originalUrl);
      await pg.locator("#paste-submit").click();
      await pg.getByRole("button", { name: `Recover this lesson: ${fx.id}` }).click();
      const panel = pg.locator(".lesson-panel").first();
      await panel.waitFor();
      const text = ((await panel.locator(".manual-steps, .alternative, .phone-note").allTextContents()).join(" ")).replace(/\s+/g, " ");
      for (const h of p.has) check(`keys: ${p.name} shows "${h.trim()}"`, text.includes(h), text.slice(0, 400));
      for (const h of p.hasNot) check(`keys: ${p.name} omits "${h}"`, !text.includes(h));
      const hasBookmark = (await panel.locator("details.bookmarklet").count()) > 0;
      check(`keys: ${p.name} ${p.mobile ? "has no bookmark shortcut" : "offers the bookmark shortcut"}`, hasBookmark === !p.mobile);
      check(`keys: ${p.name} offers the file chooser`, (await panel.locator("input[type=file]").count()) === 1);
      await ctx.close();
    });
  }
}

/** The bookmark: run on a stand-in capture page whose origin is web.archive.org (the archive is answered locally). */
async function bookmarkScenario(browser: Browser, appOrigin: string): Promise<void> {
  group("The bookmark on the capture page (the archive answered locally)");
  const fx = FIXTURES.find((f) => f.name === "print-lesson")!;
  const html = captureHtml(fx);
  const s = await newSession(browser, [appOrigin, "https://web.archive.org", "https://other.example"], { appOrigin });
  const archiveRequests: string[] = [];
  await s.context.route("https://web.archive.org/**", (route) => {
    const url = route.request().url();
    archiveRequests.push(url);
    const body = url.includes("0000000000") ? "<html><body>The Wayback Machine has not archived that URL.</body></html>" : html;
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body });
  });
  await s.context.route("https://other.example/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>another site</body></html>" }));
  const app = await s.context.newPage();
  await app.goto(`${appOrigin}/`);
  await openPaste(app);
  await app.locator("#paste-input").fill(fx.originalUrl);
  await app.locator("#paste-submit").click();
  await app.getByRole("button", { name: `Recover this lesson: ${fx.id}` }).click();
  const panel = app.locator(".lesson-panel").first();
  await panel.waitFor();
  await step("bookmark: the panel offers it", async () => {
    await panel.locator("details.bookmarklet summary").click();
    const link = panel.locator("a.bookmarklet-link");
    const href = (await link.getAttribute("href")) ?? "";
    check("bookmark: the link is a javascript: address for this page", href === bookmarkletUrl(`${appOrigin}/`), href.slice(0, 80));
    await link.click();
    check("bookmark: clicking it on this page does nothing but explain", ((await panel.locator("details.bookmarklet [role=status]").textContent()) ?? "").includes("Drag this link"));
    check("bookmark: it has a copy button for keyboard users", (await panel.getByRole("button", { name: "Copy the bookmark address" }).count()) === 1);

    // Run it on the capture page, as the browser does for a click on the bookmark.
    const capture = await s.context.newPage();
    await capture.goto(`https://web.archive.org/web/20200102030405id_/${fx.originalUrl}`);
    await capture.evaluate((href) => {
      const a = document.createElement("a");
      a.href = href;
      a.id = "bm";
      a.textContent = "bookmark";
      a.style.cssText = "position:fixed;bottom:0;left:0;padding:20px;background:#fff";
      document.body.append(a);
    }, href);
    const popupPromise = s.context.waitForEvent("page", { timeout: 15_000 });
    await capture.click("#bm");
    const popup = await popupPromise;
    await popup.waitForLoadState();
    const read = popup.locator(".lesson-panel").getByText(/Lesson found:/);
    await read.waitFor({ timeout: 15_000 });
    check("bookmark: the app opened with the lesson already read", true);
    check("bookmark: the address was cleared of the capture text", !popup.url().includes("capture="), popup.url().slice(0, 100));
    const message = (await popup.locator("#results-mount .hint").first().textContent()) ?? "";
    check("bookmark: the page says where the entry came from", message.includes("The bookmark sent the page for"), message);
    const rows = await popup.locator(".result-row").allTextContents();
    check("bookmark: the entry is in the results as recoverable", rows.some((r) => r.includes(fx.id) && r.includes("recoverable")), rows.join(" | ").slice(0, 200));
    check("bookmark: the capture was read from the page, with one request to the archive page itself", archiveRequests.filter((u) => u.includes(fx.id)).length === 2, archiveRequests.join(" | "));

    // On a page with no lesson it explains and opens nothing.
    const none = await s.context.newPage();
    const dialogs: string[] = [];
    none.on("dialog", (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    await none.goto("https://web.archive.org/web/20200102030405id_/https://trinket.io/embed/python/0000000000");
    await none.evaluate((h) => {
      const a = document.createElement("a");
      a.href = h;
      a.id = "bm";
      a.textContent = "bookmark";
      a.style.cssText = "position:fixed;bottom:0;left:0;padding:20px;background:#fff";
      document.body.append(a);
    }, href);
    const before = s.context.pages().length;
    await none.click("#bm");
    await none.waitForTimeout(1500);
    check("bookmark: on a page with no lesson it says so and opens nothing", dialogs.some((d) => d.includes("holds no lesson")) && s.context.pages().length === before, dialogs.join(" | "));

    // On any other site it refuses.
    const other = await s.context.newPage();
    const otherDialogs: string[] = [];
    other.on("dialog", (d) => {
      otherDialogs.push(d.message());
      void d.dismiss();
    });
    await other.goto("https://other.example/page");
    await other.evaluate((h) => {
      const a = document.createElement("a");
      a.href = h;
      a.id = "bm";
      a.textContent = "bookmark";
      a.style.cssText = "position:fixed;bottom:0;left:0;padding:20px;background:#fff";
      document.body.append(a);
    }, href);
    await other.click("#bm");
    await other.waitForTimeout(800);
    check("bookmark: on another site it refuses", otherDialogs.some((d) => d.includes("capture page at web.archive.org")), otherDialogs.join(" | "));
  });
  const foreign = s.requests.filter((u) => {
    const o = originOf(u);
    return o !== null && o !== appOrigin && o !== "https://web.archive.org" && o !== "https://other.example";
  });
  check("bookmark: no request to any origin except the app and the stand-in archive", foreign.length === 0, foreign.join(", "));
  check("bookmark: no uncaught page errors", s.pageErrors.length === 0, s.pageErrors.join(" | "));
}

class ManualOnlyDone extends Error {}

/* ---------- main ---------- */

/* ---------- scenario: a lesson too long for a link (Req 45) ---------- */

async function longLessonScenario(browser: Browser, appOrigin: string): Promise<void> {
  group("A lesson too long for a link: no link, two downloads, the page runs from disk (Req 45)");
  const s = await newSession(browser, [appOrigin], { appOrigin });
  const page = await s.context.newPage();
  const dir = mkdtempSync(join(tmpdir(), "afterclass-long-"));
  await step("long lesson", async () => {
    await page.goto(`${appOrigin}/`);
    await openPaste(page);
    await page.locator("#paste-input").fill(`<iframe src="${LONG_FIXTURE.originalUrl}"></iframe>`);
    await page.locator("#paste-submit").click();
    await page.locator(".result-row").first().waitFor();
    await page.getByRole("button", { name: `Recover this lesson: ${LONG_FIXTURE.id}` }).click();
    const panel = page.locator(".lesson-panel");
    await panel.waitFor();
    await pasteText(page, panel.locator(".drop-zone textarea"), readFileSync(join(CAPTURES, LONG_FIXTURE.captureFile), "utf8"));
    await panel.locator(".replacement-downloads").waitFor();

    const lengthLine = (await panel.locator(".replacement-length").textContent()) ?? "";
    check("the length and the limit are shown, and no link is offered", /Encoded length: \d+ characters\. Limit: 8000 characters\./.test(lengthLine) && (await panel.locator('textarea[id$="-replacement-url"]').count()) === 0, lengthLine);
    const why = (await panel.locator(".replacement-downloads").textContent()) ?? "";
    check("the panel says why there is no link", why.includes("Why there is no link"), why.slice(0, 160));

    // The lesson still runs in this page, with an entity-escaped single file read correctly (Req 4.9).
    const frame = panel.frameLocator("iframe");
    await frame.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
    await frame.locator("#run").click();
    await frame.locator("#run-state", { hasText: /^Finished$/ }).waitFor({ timeout: 30_000 });
    const out = (await frame.locator("#output").textContent()) ?? "";
    check("the long lesson runs in the page (quotes and < read correctly)", out.includes("rows: 320") && out.includes(`1 < 2 and "quoted" and it's fine`), out.slice(0, 200));

    // Zip.
    const [zipDownload] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: /Download the lesson files/ }).click()]);
    const zipPath = join(dir, "lesson.zip");
    await zipDownload.saveAs(zipPath);
    const entries = unzipSync(new Uint8Array(readFileSync(zipPath)));
    check("zip: entry names are safe and complete", JSON.stringify(Object.keys(entries).sort()) === JSON.stringify(["README.txt", "data.txt", "main.py"]), Object.keys(entries).join(", "));
    check("zip: main.py is the lesson's source exactly", entries["main.py"] !== undefined && strFromU8(entries["main.py"]) === LONG_MAIN);
    const readme = entries["README.txt"] !== undefined ? strFromU8(entries["README.txt"]) : "";
    check(
      "zip: README.txt has the provenance text and the Wayback address",
      readme.includes("This is an archived copy by its original author. Captured by the Internet Archive on 2019-03-10 10:11:12 UTC.") &&
        readme.includes(`https://web.archive.org/web/${LONG_FIXTURE.timestamp}id_/`),
      readme.slice(0, 300),
    );

    // One page.
    const [htmlDownload] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: /Download one page/ }).click()]);
    const htmlPath = join(dir, "lesson.html");
    await htmlDownload.saveAs(htmlPath);
    const html = readFileSync(htmlPath, "utf8");
    check("page: made from the template with this lesson in it and nothing left over", !html.includes("__AFTERCLASS_FRAGMENT__") && !html.includes("AFTERCLASS_PROVENANCE") && html.includes("afterclass-standalone-fragment"), `${html.length} bytes`);
    check("page: the provenance is written in the file too", html.includes("<!-- This is an archived copy by its original author."), "");
    check("page: it holds one lesson (the fragment is this lesson's and no other fixture text is in it)", html.split("rows: %d").length === 1, "");
    await htmlDownload.delete().catch(() => undefined);

    // Open it from disk. Nothing but file: may be requested, and the engine of this lesson (the fork) must load from the page itself.
    const offline = await newSession(browser, []);
    const local = await offline.context.newPage();
    await local.goto(`file://${htmlPath}`);
    await local.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
    check("page from disk: provenance statement and Wayback link", ((await local.locator("#prov-text").textContent()) ?? "").includes("archived copy by its original author") && ((await local.locator("#prov-link").getAttribute("href")) ?? "").startsWith("https://web.archive.org/web/"), "");
    check("page from disk: the lesson uses the fork engine, loaded from inside the page", ((await local.locator("#engine-note").textContent()) ?? "").includes("Trinket's Skulpt fork"), (await local.locator("#engine-note").textContent()) ?? "");
    await local.locator("#run").click();
    await local.locator("#run-state", { hasText: /^Finished$/ }).waitFor({ timeout: 30_000 });
    const localOut = (await local.locator("#output").textContent()) ?? "";
    check("page from disk: the lesson runs", localOut.includes("rows: 320") && localOut.includes(`1 < 2 and "quoted" and it's fine`), localOut.slice(0, 200));
    const nonFile = offline.requests.filter((u) => !u.startsWith("file:") && !u.startsWith("data:"));
    check(`page from disk: ${offline.requests.length} requests, none over the network`, nonFile.length === 0, nonFile.slice(0, 3).join(", "));
    check("page from disk: no CSP violations and no console errors", offline.cspMessages.length === 0 && offline.consoleErrors.length === 0 && offline.pageErrors.length === 0, [...offline.cspMessages, ...offline.consoleErrors, ...offline.pageErrors].slice(0, 3).join(" | "));
    await offline.context.close();
  });
  rmSync(dir, { recursive: true, force: true });
  assertSessionClean("long lesson", s, [appOrigin]);
  await s.context.close();
}

/* ---------- scenario: a flood of output, and a running animation (Req 46) ---------- */

function totalFloodChars(lastLine: number): number {
  const head = "flood line ".length;
  const tail = " of a program that never stops\n".length;
  let total = 0;
  for (let i = 1; i <= lastLine; i++) total += head + String(i).length + tail;
  return total;
}

async function floodScenario(browser: Browser, origin: string): Promise<void> {
  group("Output flood: capped tail, drop count, responsive page, Stop (Req 46)");
  const s = await newSession(browser, [origin]);
  const page = await s.context.newPage();
  await step("flood", async () => {
    const frag = encodeFragment({ files: FLOOD_FILES, name: "Flood", language: "python", captureTimestamp: "20200102030405", originalUrl: "https://trinket.io/embed/python/f1d000000b" });
    await page.goto(`${origin}/runner.html#${frag}`);
    await page.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
    await page.evaluate(() => {
      const w = window as unknown as { __gap: { max: number; last: number } };
      w.__gap = { max: 0, last: performance.now() };
      setInterval(() => {
        const now = performance.now();
        w.__gap.max = Math.max(w.__gap.max, now - w.__gap.last);
        w.__gap.last = now;
      }, 20);
    });
    await page.locator("#run").click();
    await page.locator("#run-state", { hasText: new RegExp(`^${RUNNING_STATE_TEXT}$`) }).waitFor();
    check(`state while running reads "${RUNNING_STATE_TEXT}"`, true);
    await page.waitForTimeout(5000);
    const mid = await page.evaluate(() => ({ len: (document.getElementById("output")?.textContent ?? "").length, cut: document.getElementById("output-cut")?.textContent ?? "", hidden: document.getElementById("output-cut")?.hidden ?? true }));
    check(`the pane holds at most ${OUTPUT_CAP_CHARS} characters during the flood (${mid.len})`, mid.len <= OUTPUT_CAP_CHARS && mid.len > OUTPUT_CAP_CHARS / 2, String(mid.len));
    check("the cut note is shown with a count", !mid.hidden && /^Output cut: the first [\d,]+ characters were dropped and the last [\d,]+ are shown\.$/.test(mid.cut), mid.cut);
    const gap = await page.evaluate(() => (window as unknown as { __gap: { max: number } }).__gap.max);
    check(`the page stays responsive during the flood (longest gap between 20 ms timer ticks ${Math.round(gap)} ms)`, gap < 1000, String(gap));

    const clicked = Date.now();
    await page.locator("#stop").click();
    await page.locator("#run-state", { hasText: /^Stopped$/ }).waitFor({ timeout: 10_000 });
    const stopMs = Date.now() - clicked;
    check(`Stop ends the run during a flood (${stopMs} ms, limit ${RUNNER_STOP_TIMEOUT_MS} ms)`, stopMs <= RUNNER_STOP_TIMEOUT_MS, String(stopMs));
    const end = await page.evaluate(() => ({ text: document.getElementById("output")?.textContent ?? "", cut: document.getElementById("output-cut")?.textContent ?? "" }));
    check("the tail ends with [stopped] and the last line before it is whole", /flood line \d+ of a program that never stops\n\n\[stopped\]\n$/.test(end.text), JSON.stringify(end.text.slice(-120)));
    const last = /flood line (\d+) of a program that never stops\n\n\[stopped\]\n$/.exec(end.text);
    const note = /the first ([\d,]+) characters were dropped and the last ([\d,]+) are shown/.exec(end.cut);
    if (last !== null && note !== null) {
      const dropped = Number(note[1]!.replace(/,/g, ""));
      const kept = Number(note[2]!.replace(/,/g, ""));
      const total = totalFloodChars(Number(last[1])) + "\n[stopped]\n".length;
      check(`dropped (${dropped}) plus kept (${kept}) equals everything printed (${total})`, kept === end.text.length && dropped + kept === total, `${dropped}+${kept} vs ${total}`);
    } else check("the drop count can be read from the note", false, end.cut);
    // The page answers after the flood.
    check("the page answers after Stop", (await page.evaluate(() => document.title)).length > 0);
    // Run again: the note starts over.
    await page.locator("#run").click();
    await page.locator("#run-state", { hasText: new RegExp(`^${RUNNING_STATE_TEXT}$`) }).waitFor();
    await page.locator("#stop").click();
    await page.locator("#run-state", { hasText: /^Stopped$/ }).waitFor({ timeout: 10_000 });
    check("a second run starts a fresh pane", ((await page.locator("#output").textContent()) ?? "").length <= OUTPUT_CAP_CHARS);
  });
  await page.close();

  // First frame of an animation, while the program is still running.
  const animations: { name: string; language: string; code: string; where: string }[] = [
    { name: "turtle loop", language: "python", where: "#turtle", code: "import turtle\nt = turtle.Turtle()\nwhile True:\n    t.forward(2)\n    t.left(3)\n" },
    {
      name: "Processing draw loop",
      language: "python",
      where: "#processing",
      code: "from processing import *\ndef setup():\n    size(100, 100)\ndef draw():\n    background(10)\n    rect(10, 10, 20, 20)\nrun()\n",
    },
  ];
  for (const a of animations) {
    await step(`first frame: ${a.name}`, async () => {
      const p = await s.context.newPage();
      const frag = encodeFragment({ files: [{ name: "main.py", content: a.code }], name: a.name, language: a.language, captureTimestamp: "20200102030405", originalUrl: "https://trinket.io/embed/python/f1d000000c" });
      await p.goto(`${origin}/runner.html#${frag}`);
      await p.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
      await p.locator("#run").click();
      await p.locator("#run-state", { hasText: new RegExp(`^${RUNNING_STATE_TEXT}$`) }).waitFor();
      const started = Date.now();
      let drawn = 0;
      while (Date.now() - started < 3000 && drawn === 0) {
        drawn = (await canvasHasPixels(p.locator(a.where))).drawn;
        if (drawn === 0) await p.waitForTimeout(100);
      }
      check(`${a.name}: the first frame is on the canvas while the state reads running (${Date.now() - started} ms)`, drawn > 0 && Date.now() - started < 1500, `drawn=${drawn}`);
      const state = (await p.locator("#run-state").textContent()) ?? "";
      check(`${a.name}: still running, and the state says how to end it`, state === RUNNING_STATE_TEXT, state);
      await p.locator("#stop").click();
      await p.locator("#run-state", { hasText: /^Stopped$/ }).waitFor({ timeout: 10_000 });
      await p.close();
    });
  }
  assertSessionClean("flood", s, [origin]);
  await s.context.close();
}

async function main(): Promise<void> {
  if (!existsSync(join(DIST, "index.html"))) {
    console.error("dist/ is missing. Run `npm run build` first.");
    process.exit(2);
  }
  const app = await serveDist(true);
  const real = await serveDist(false);
  console.log(`Serving dist/ at ${app.origin}/ and ${app.origin}${SUB_PATH} (index files from tests/fixtures/index/)`);
  console.log(`Serving dist/ with the built index at ${real.origin}/`);

  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    console.error("Could not launch Chromium here. Nothing was verified.");
    console.error(e instanceof Error ? e.message : String(e));
    app.server.close();
    real.server.close();
    process.exit(3);
  }
  console.log(`Browser: Chromium ${browser.version()} (headless)`);

  try {
    if (process.argv.includes("--manual")) {
      // Only the manual step (npm run verify:inputs).
      await manualInputScenario(browser, app.origin);
      await bookmarkScenario(browser, app.origin);
      throw new ManualOnlyDone();
    }
    const recovered = await appScenario(browser, app.origin);
    const okFixtures = FIXTURES.filter((f) => f.expectedExtraction === "ok");
    check(`all ${okFixtures.length} loadable fixtures produced a Replacement_URL`, recovered.length === okFixtures.length, `got ${recovered.length}`);
    await replacementScenario(browser, app.origin, recovered);
    await snippetScenario(browser, app.origin, recovered);
    await subPathScenario(browser, app.origin);
    await phoneScenario(browser, app.origin, recovered.find((r) => r.fx.name === "print-lesson"));
    await firstScreenScenario(browser, real.origin);
    await demoScenario(browser, real.origin);
    await demoFrameScenario(browser, real.origin);
    await identityScenario(browser, app.origin);
    await longLessonScenario(browser, app.origin);
    await floodScenario(browser, app.origin);
    await manualInputScenario(browser, app.origin);
    await bookmarkScenario(browser, app.origin);
    await realIndexScenario(browser, real.origin);
    await liveCheckScenario(browser, real.origin);
  } catch (e) {
    if (!(e instanceof ManualOnlyDone)) throw e;
  } finally {
    await browser.close();
    app.server.close();
    real.server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length} assertions: ${results.length - failed.length} passed, ${failed.length} failed`);
  for (const f of failed) console.log(`  FAILED [${f.group}] ${f.name}${f.detail !== "" ? `: ${f.detail}` : ""}`);
  process.exit(failed.length === 0 ? 0 : 1);
}

/** `--runtime`: engine measurement over the Fidelity_Fixtures (npm run verify:runtime). */
async function runtimeMain(): Promise<void> {
  const { server, origin } = await serveHarness();
  const browser = await launch();
  try {
    const outcomes = await measureFixtureTable(browser, origin, new Date().toISOString().slice(0, 10));
    const variants = await measureVariants(browser, origin);
    const rulesComparison = await measureRulesComparison(browser, origin);
    const runnerServers = await serveRunner();
    let regression: Awaited<ReturnType<typeof runRegressionChecks>> = [];
    let comparison: Awaited<ReturnType<typeof measureDefaultComparison>> = [];
    let defects: Awaited<ReturnType<typeof measureLessonDefects>> = [];
    let runnerOutcomes: Awaited<ReturnType<typeof measureRunnerRows>> = [];
    try {
      runnerOutcomes = await measureRunnerRows(browser, runnerServers, new Date().toISOString().slice(0, 10));
      comparison = await measureDefaultComparison(browser, runnerServers);
      defects = await measureLessonDefects(browser, runnerServers);
      regression = await runRegressionChecks(browser, runnerServers);
    } finally {
      runnerServers.close();
    }
    const runnerReport = buildVerifyReport(runnerOutcomes);
    writeEngineTable(outcomes, {
      variants,
      regression,
      runnerRows: runnerReport.rows,
      runnerCounts: runnerReport.counts,
      runnerNotRun: runnerReport.notRun,
      defaultComparison: comparison,
      lessonDefects: defects,
      rulesComparison,
    });
    const report = buildVerifyReport(outcomes);
    writeDocTables(report, variants, regression, runnerReport, comparison, defects, rulesComparison);
    console.log("Engine default comparison (Runner, every fixture, forced engines):");
    console.log(renderComparisonMarkdown(comparison));
    console.log("\nLesson-defect fixtures (circular import):");
    for (const d of defects) console.log(`${d.fixture}: ${JSON.stringify(d.result)}; note shown: ${d.noteShown}`);
    console.log("\nRegression checks per shipped engine:");
    for (const r of regression) console.log(`regression ${r.engine}: ${r.passed ? "passed" : "FAILED"}: ${r.check}${r.passed ? "" : ` (${r.detail})`}`);
    console.log("\nRunner rows (what a visitor gets, with the predicted class):");
    console.log(renderVerifyReportText(runnerReport));
    console.log("Raw engine rows (every fixture under every engine):");
    console.log(renderVerifyReportText(report));
    const allRun = report.notRun.length === 0 && runnerReport.notRun.length === 0;
    const expectedFixtures = RUNTIME_FIXTURES.length;
    const complete = runnerReport.fixturesRun + runnerReport.notRun.length === expectedFixtures;
    process.exitCode = allRun && complete && regression.every((r) => r.passed) ? 0 : 1;
  } finally {
    await browser.close();
    server.close();
  }
}

(process.argv.includes("--runtime") ? runtimeMain() : main()).catch((e) => {
  console.error(e);
  process.exit(1);
});
