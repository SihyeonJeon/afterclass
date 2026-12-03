/**
 * Browser checks for the archived image rule (Req 32.9, 33). The Internet Archive is replaced by
 * the test: every request to web.archive.org is answered here and nothing leaves the machine.
 *
 *  - first attempt (timestamp 2) answered HTTP 500 text/html, second attempt (the lesson's
 *    timestamp) answered 200 image/png, the third must not be asked;
 *  - file names built at run time are all requested and found by the program;
 *  - 21 assets: at most 6 in flight, progress text, Run starts after every asset has settled;
 *  - one asset that never answers: it is reported as not loaded after its time, the rest load;
 *  - no Content Security Policy violation on turtle, Processing and plain lessons;
 *  - 21 assets that all fail: the question after 3, nothing requested for the 4th until answered,
 *    "try the rest" asks for all, "skip" starts the program with the rest reported as skipped (Req 37);
 *  - the line-number gutter follows the code when it scrolls.
 */

import type { Browser, Route } from "@playwright/test";
import { FIXTURE_ASSET_HOST, fixtureAssetUrl } from "../fixtures/assets";
import { encodeFragment } from "../../core/src/fragment";
import { runInRunner, type RunnerServers } from "./runner-session";
import { RUNNING_STATE_TEXT } from "../../app/src/runner/runner-model";
import type { RegressionResult } from "./regression";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);
const LESSON_TS = "20200102030405";

function kindOf(url: string): "latest" | "lesson" | "shutdown" | "other" {
  if (url.includes("/web/2im_/")) return "latest";
  if (url.includes(`/web/${LESSON_TS}im_/`)) return "lesson";
  if (url.includes("/web/20260831000000im_/")) return "shutdown";
  return "other";
}

const archive = (urls: string[]): string[] => urls.filter((u) => u.startsWith("https://web.archive.org/"));

export async function runArchiveImageChecks(browser: Browser, servers: RunnerServers): Promise<RegressionResult[]> {
  const out: RegressionResult[] = [];
  const add = (check: string, passed: boolean, detail = ""): void => {
    out.push({ engine: "fork", check, passed, detail: passed ? "" : detail });
  };

  // --- 1 and 2: 500 text/html first, PNG second; names built at run time ---------------------------
  try {
    const assets = [
      { name: "intro.png", url: fixtureAssetUrl(31) },
      { name: "prefix_0.png", url: fixtureAssetUrl(32) },
      { name: "prefix_1.png", url: fixtureAssetUrl(33) },
    ];
    const code = [
      "from processing import *",
      "a = b = c = None",
      "def setup():",
      "    global a, b, c",
      "    size(120, 60)",
      "    a = loadImage('intro.png')",
      "    names = []",
      "    for i in range(2):",
      "        names.append('prefix_' + str(i) + '.png')",
      "    b = loadImage(names[0])",
      "    c = loadImage(names[1])",
      "def draw():",
      "    background(0)",
      "    image(a, 0, 0, 40, 60)",
      "    image(b, 40, 0, 40, 60)",
      "    image(c, 80, 0, 40, 60)",
      "    print('drew 3 images')",
      "    exit()",
      "run()",
      "",
    ].join("\n");
    const order: string[] = [];
    const r = await runInRunner(
      browser,
      servers,
      { files: [{ name: "main.py", content: code }], language: "python", assetNames: assets.map((a) => a.name), assetReferences: assets, archivedImageMode: true },
      {
        engine: "fork",
        timeoutMs: 30_000,
        archiveRoute: (route: Route) => {
          const url = route.request().url();
          order.push(url);
          // The first attempt is a capture the browser must refuse: HTTP 500, text/html.
          if (kindOf(url) === "latest") return route.fulfill({ status: 500, contentType: "text/html", body: "<html><body>error</body></html>" });
          if (kindOf(url) === "lesson") return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
          return route.fulfill({ status: 500, contentType: "text/html", body: "<html></html>" });
        },
      },
    );
    const firstSeen = (a: { url: string }): { latest: number; lesson: number } => ({
      latest: order.findIndex((u) => u === `https://web.archive.org/web/2im_/${a.url}`),
      lesson: order.findIndex((u) => u === `https://web.archive.org/web/${LESSON_TS}im_/${a.url}`),
    });
    const seen = assets.map(firstSeen);
    add(
      "archived images: attempt 1 (latest) answered 500 text/html, attempt 2 (the lesson's timestamp) answered image/png; each asset asks the latest capture first, then the lesson's, never the third",
      seen.every((x) => x.latest >= 0 && x.lesson > x.latest) && !order.some((u) => kindOf(u) === "shutdown"),
      `order=${order.slice(0, 8).join(" | ")}`,
    );
    add(
      "archived images: the result per asset says which attempt loaded, and the images section has one summary line (the program output stays clean)",
      r.assetItems.length === 3 &&
        r.assetItems.every((t) => t.includes("loaded (capture from the lesson's date, attempt 2)")) &&
        r.assetsProgressFinal === "3 of 3 images loaded (3 from the capture from the lesson's date)." && !r.output.includes("[archived images]"),
      `items=${JSON.stringify(r.assetItems)} output=${r.output.slice(0, 250)} summary=${r.assetsProgressFinal}`,
    );
    add(
      "archived images: names built at run time ('prefix_' + str(i) + '.png') are requested and drawn; the sketch finishes with drawn pixels",
      r.observed.kind === "finished normally" &&
        assets.every((a) => archive(r.requests).includes(`https://web.archive.org/web/${LESSON_TS}im_/${a.url}`)) &&
        r.output.includes("drew 3 images") &&
        r.processingLitPixels > 1000,
      `result=${JSON.stringify(r.observed)} lit=${r.processingLitPixels} output=${r.output.slice(0, 200)}`,
    );
    add("runner page: no Content Security Policy violation for a Processing sketch with archived images", r.cspViolations.length === 0, r.cspViolations.join(" | "));
  } catch (e) {
    add("archived images: 500 then PNG, names built at run time", false, String(e).split("\n")[0] ?? "");
  }

  // --- 3: 21 assets, parallel limit, progress, Run after all settled ---------------------------------
  const turtleCode = [
    "import turtle",
    "screen = turtle.Screen()",
    "for i in range(21):",
    "    screen.addshape('frame_' + str(i) + '.png')",
    "t = turtle.Turtle()",
    "t.shape('frame_20.png')",
    "print('registered 21')",
    "",
  ].join("\n");
  const frames = Array.from({ length: 21 }, (_, i) => ({ name: `frame_${i}.png`, url: fixtureAssetUrl(60 + i) }));
  try {
    let inFlight = 0;
    let peak = 0;
    let lastAnswered = 0;
    const r = await runInRunner(
      browser,
      servers,
      { files: [{ name: "main.py", content: turtleCode }], language: "python", assetNames: frames.map((a) => a.name), assetReferences: frames, archivedImageMode: true },
      {
        engine: "fork",
        timeoutMs: 40_000,
        archiveRoute: async (route: Route) => {
          inFlight++;
          peak = Math.max(peak, inFlight);
          await new Promise((ok) => setTimeout(ok, 250));
          await route.fulfill({ status: 200, contentType: "image/png", body: PNG });
          inFlight--;
          lastAnswered = Date.now();
        },
      },
    );
    const running = r.stateLog.find((l) => l.text === RUNNING_STATE_TEXT)?.t ?? 0;
    add(
      `21 assets: at most 6 loaded at a time and more than one (peak ${peak})`,
      peak <= 6 && peak > 1 && archive(r.requests).length >= 21,
      `peak=${peak} archive requests=${archive(r.requests).length}`,
    );
    const midway = r.progressSeen.filter((t) => /^\d+ of 21 images loaded$/.test(t));
    add(
      "21 assets: progress is shown as 'N of 21 images loaded' and ends at 21 of 21",
      r.progressSeen[0] === "0 of 21 images loaded" && midway.length >= 5 && midway.at(-1) === "21 of 21 images loaded" && r.assetsProgressFinal.startsWith("21 of 21 images loaded"),
      `progress=${JSON.stringify(r.progressSeen)}`,
    );
    add(
      "21 assets: the program starts only after every image has settled, and finishes",
      running > 0 && running >= lastAnswered - 5 && r.observed.kind === "finished normally" && r.output.includes("registered 21"),
      `running=${running} lastAnswered=${lastAnswered} result=${JSON.stringify(r.observed)} output=${r.output.slice(0, 200)}`,
    );
    add(
      "21 assets: it took a few seconds, not one request after the other (21 x 250 ms in series would be 5.25 s)",
      running - r.clickedAt < 4500,
      `ms from Run to start=${running - r.clickedAt}`,
    );
    add("runner page: no Content Security Policy violation for a turtle lesson with archived images", r.cspViolations.length === 0, r.cspViolations.join(" | "));
  } catch (e) {
    add("21 assets: parallel limit and progress", false, String(e).split("\n")[0] ?? "");
  }

  // --- 4: one asset never answers -------------------------------------------------------------------
  try {
    const r = await runInRunner(
      browser,
      servers,
      { files: [{ name: "main.py", content: turtleCode }], language: "python", assetNames: frames.map((a) => a.name), assetReferences: frames, archivedImageMode: true },
      {
        engine: "fork",
        timeoutMs: 90_000,
        archiveRoute: (route: Route) => {
          if (route.request().url().includes(frames[5]!.url)) return; // never answered
          return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
        },
      },
    );
    const running = r.stateLog.find((l) => l.text === RUNNING_STATE_TEXT)?.t ?? 0;
    const waited = running - r.clickedAt;
    add(
      `an image that never answers is given up after its time (waited ${waited} ms, between 44 and 52 s), the other 20 load, the program runs`,
      waited >= 44_000 && waited <= 52_000 && r.progressSeen.includes("20 of 21 images loaded, 1 not loaded") && r.observed.kind === "finished normally",
      `waited=${waited} progress=${JSON.stringify(r.progressSeen.slice(-2))} result=${JSON.stringify(r.observed)}`,
    );
    add(
      "an image that never answers is named as not loaded in the asset list, the summary line and the output",
      r.assetItems[5]?.startsWith("frame_5.png: not loaded") === true && r.assetsProgressFinal.includes("Not loaded: frame_5.png") && r.output.includes('"frame_5.png" couldn\'t be loaded'),
      `item=${r.assetItems[5]} output=${r.output.slice(0, 250)}`,
    );
  } catch (e) {
    add("an image that never answers", false, String(e).split("\n")[0] ?? "");
  }

  // --- 4b: every asset fails: the question after 3 assets (Req 37) ---------------------------------------
  const failing = (route: Route): Promise<void> => route.fulfill({ status: 404, contentType: "text/html", body: "<p>not found</p>" });
  const stallLesson = { files: [{ name: "main.py", content: turtleCode }], language: "python", assetNames: frames.map((a) => a.name), assetReferences: frames, archivedImageMode: true };
  const assetIndex = (url: string): number => frames.findIndex((f) => url.includes(f.url));
  try {
    const r = await runInRunner(browser, servers, stallLesson, { engine: "fork", timeoutMs: 120_000, archiveRoute: failing, stallAnswer: "skip" });
    const before = r.stallRequests.afterWaiting.map(assetIndex);
    add(
      "21 assets that all fail: after 3 assets the question names the rest and no request is made for a new asset while it is open",
      r.stallQuestion.includes("first 3 images") && /\d+ more images are still to try/.test(r.stallQuestion) && r.stallRequests.afterWaiting.length === r.stallRequests.atQuestion.length && Math.max(...before) <= 8 && r.stallQuestion.includes("more images are still to try"),
      `question=${r.stallQuestion} at=${r.stallRequests.atQuestion.length} after=${r.stallRequests.afterWaiting.length} indices=${JSON.stringify(before)}`,
    );
    const asked = archive(r.requests).map(assetIndex);
    add(
      "21 assets that all fail, skip: no request for the skipped assets, the program starts, and they are reported as skipped",
      archive(r.requests).length === r.stallRequests.afterWaiting.length && Math.max(...asked) <= 8 && r.observed.kind === "finished normally" && r.assetItems.filter((t) => t.includes("skipped, no request was made")).length >= 12 && r.assetsProgressFinal.startsWith("0 of 21 images loaded"),
      `max asset index=${Math.max(...asked)} result=${JSON.stringify(r.observed)} items=${JSON.stringify(r.assetItems.slice(-2))} summary=${r.assetsProgressFinal.slice(0, 80)}`,
    );
  } catch (e) {
    add("21 assets that all fail: the question and skip", false, String(e).split("\n")[0] ?? "");
  }
  try {
    const r = await runInRunner(browser, servers, stallLesson, { engine: "fork", timeoutMs: 120_000, archiveRoute: failing, stallAnswer: "try" });
    const asked = new Set(archive(r.requests).map(assetIndex));
    add(
      "21 assets that all fail, try the rest: every asset is requested and the program starts",
      asked.size === 21 && !asked.has(-1) && r.observed.kind === "finished normally" && r.assetItems.every((t) => t.includes("tried 3 captures")),
      `assets requested=${asked.size} result=${JSON.stringify(r.observed)} items=${JSON.stringify(r.assetItems.slice(-2))}`,
    );
  } catch (e) {
    add("21 assets that all fail: try the rest", false, String(e).split("\n")[0] ?? "");
  }

  // --- 5: mode off sends nothing, also with 21 assets ------------------------------------------------
  try {
    const r = await runInRunner(
      browser,
      servers,
      { files: [{ name: "main.py", content: turtleCode }], language: "python", assetNames: frames.map((a) => a.name), assetReferences: frames },
      { engine: "fork", fakeArchive: "image", timeoutMs: 20_000 },
    );
    const touched = r.requests.filter((u) => u.startsWith("https://web.archive.org/") || u.includes(FIXTURE_ASSET_HOST));
    add("archived images off with 21 assets: no request to web.archive.org or an asset address", touched.length === 0, touched.slice(0, 3).join(", "));
  } catch (e) {
    add("archived images off with 21 assets", false, String(e).split("\n")[0] ?? "");
  }

  // --- 6: no policy violation, plain/turtle/Processing; 7: the gutter ---------------------------------
  try {
    const plain = Array.from({ length: 70 }, (_, i) => `x${i} = ${i}`).join("\n") + "\nprint('ok')\n";
    const lessons: [string, string][] = [
      ["plain", plain],
      ["turtle", "import turtle\nt = turtle.Turtle()\nt.forward(30)\nprint('ok')\n"],
      ["Processing", "from processing import *\ndef setup():\n    size(60, 60)\ndef draw():\n    background(0)\n    print('ok')\n    exit()\nrun()\n"],
    ];
    for (const [label, content] of lessons) {
      const r = await runInRunner(browser, servers, { files: [{ name: "main.py", content }], language: "python" }, { engine: label === "Processing" ? "fork" : "stock", timeoutMs: 20_000 });
      add(`runner page: no Content Security Policy violation for a ${label} lesson`, r.cspViolations.length === 0 && r.observed.kind === "finished normally", `${r.cspViolations.join(" | ")} ${JSON.stringify(r.observed)}`);
    }
  } catch (e) {
    add("runner page: policy violations", false, String(e).split("\n")[0] ?? "");
  }

  // --- 7: the gutter scrolls with the code, standalone Runner at two widths ----------------------------
  try {
    const long = Array.from({ length: 90 }, (_, i) => `value_${i} = ${i}`).join("\n") + "\nprint('end')\n";
    const frag = encodeFragment({
      files: [{ name: "main.py", content: long }],
      name: "Gutter check",
      language: "python",
      captureTimestamp: LESSON_TS,
      originalUrl: "https://trinket.io/embed/python/f1d000000a",
    });
    for (const width of [1100, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await page.goto(`${servers.runnerOrigin}/runner.html${frag.startsWith("#") ? frag : "#" + frag}`);
      await page.waitForSelector(".editor-area");
      const m = (await page.evaluate(`(async () => {
        const a = document.querySelector(".editor-area"), g = document.querySelector(".editor-gutter");
        const lineH = parseFloat(getComputedStyle(a).lineHeight);
        const pos = [];
        for (const frac of [0, 0.37, 1]) {
          a.scrollTop = Math.round((a.scrollHeight - a.clientHeight) * frac);
          a.dispatchEvent(new Event("scroll"));
          await new Promise((r) => requestAnimationFrame(r));
          pos.push({ area: a.scrollTop, gutter: g.scrollTop });
        }
        const lines = g.textContent.split("\\n").length;
        const padTop = parseFloat(getComputedStyle(a).paddingTop);
        const lastTop = padTop + (lines - 1) * lineH - g.scrollTop;
        return { pos, lines, lastTop, gutterH: g.clientHeight, areaH: a.clientHeight, lineH, gutterClipped: g.scrollWidth > g.clientWidth + 1 };
      })()`)) as { pos: { area: number; gutter: number }[]; lines: number; lastTop: number; gutterH: number; areaH: number; lineH: number; gutterClipped: boolean };
      add(
        `editor at ${width} px: the line numbers move with the code (gutter scroll equals code scroll at 3 positions)`,
        m.pos.every((p) => Math.abs(p.area - p.gutter) <= 1) && m.pos[2]!.area > 100,
        JSON.stringify(m),
      );
      add(
        `editor at ${width} px: the last line number is inside the visible gutter after scrolling to the end, and two-digit numbers are not clipped`,
        m.lines >= 91 && !m.gutterClipped && m.lastTop >= 0 && m.lastTop + m.lineH <= m.gutterH + 1,
        JSON.stringify(m),
      );
      await context.close();
    }
  } catch (e) {
    add("editor gutter", false, String(e).split("\n")[0] ?? "");
  }
  return out;
}
