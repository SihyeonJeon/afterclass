/**
 * Regression checks for each shipped engine (task 22.4, Req 16.7, 16.9).
 * Original lessons written for this project. Each check runs through the built Runner
 * under the stock engine and under the fork engine, each forced with `runner.html?engine=`
 * (the Runner's default for `python` is the fork, so the stock engine has to be asked for).
 */

import { FIXTURE_ASSET_HOST, fixtureAssetUrl } from "../fixtures/assets";
import type { Browser } from "@playwright/test";
import type { EngineName } from "../../core/src/engine-report";
import { RUNNER_STOP_TIMEOUT_MS } from "../../core/src/limits";
import { ENGINE_LABEL } from "../../core/src/fidelity";
import { runInRunner, type RunnerServers } from "./runner-session";
import { LESSON_DEFECT_FIXTURES, RUNTIME_FIXTURES } from "../fixtures/runtime/index";
import { runArchiveImageChecks } from "./archive-image-checks";

export interface RegressionResult {
  engine: EngineName;
  check: string;
  passed: boolean;
  detail: string;
}

export async function runRegressionChecks(browser: Browser, servers: RunnerServers): Promise<RegressionResult[]> {
  const out: RegressionResult[] = [];
  const allowed = new Set([servers.runnerOrigin, servers.hostOrigin]);
  for (const engine of ["stock", "fork"] as const) {
    const add = (check: string, passed: boolean, detail = ""): void => {
      out.push({ engine, check, passed, detail: passed ? "" : detail });
    };
    const label = ENGINE_LABEL[engine];

    try {
      const r = await runInRunner(browser, servers, {
        files: [
          { name: "main.py", content: "import helper\nprint(helper.greet('x'))\n" },
          { name: "helper.py", content: "def greet(n):\n    return 'hello ' + n\n" },
        ],
      }, { engine });
      add("imports between lesson files", r.observed.kind === "finished normally" && r.output.includes("hello x"), JSON.stringify(r.observed) + r.output.slice(0, 120));
      add(`runner uses the ${engine} engine (${label})`, r.engineNote.includes(label), r.engineNote);
      // Sandbox and requests are properties of the page, checked on this run.
      add("sandbox attribute is allow-scripts only", r.sandboxAttribute === "allow-scripts", r.sandboxAttribute);
      add("runner has an opaque origin and cannot read its parent", r.runnerSelfOrigin === "null" && !r.parentReadable, `origin=${r.runnerSelfOrigin} parentReadable=${r.parentReadable}`);
      const foreign = r.requests.filter((u) => {
        try {
          return !allowed.has(new URL(u).origin);
        } catch {
          return false;
        }
      });
      add("no third-party requests by default", foreign.length === 0, foreign.slice(0, 3).join(", "));
    } catch (e) {
      add("imports between lesson files", false, String(e).split("\n")[0] ?? "");
    }

    try {
      const r = await runInRunner(browser, servers, {
        files: [
          { name: "main.py", content: "f = open('data.txt')\nprint(f.read().strip())\nf.close()\n" },
          { name: "data.txt", content: "from a lesson file\n" },
        ],
      }, { engine });
      add("open() of a lesson file", r.observed.kind === "finished normally" && r.output.includes("from a lesson file"), JSON.stringify(r.observed) + r.output.slice(0, 120));
    } catch (e) {
      add("open() of a lesson file", false, String(e).split("\n")[0] ?? "");
    }

    try {
      const r = await runInRunner(
        browser,
        servers,
        { files: [{ name: "main.py", content: "name = input('Your name? ')\nprint('hi ' + name)\n" }] },
        { inputs: ["Ada"], engine },
      );
      add("input() prompting", r.observed.kind === "finished normally" && r.output.includes("hi Ada"), JSON.stringify(r.observed) + r.output.slice(0, 120));
    } catch (e) {
      add("input() prompting", false, String(e).split("\n")[0] ?? "");
    }

    try {
      const r = await runInRunner(
        browser,
        servers,
        { files: [{ name: "main.py", content: "n = 0\nwhile True:\n    n = n + 1\n" }] },
        { stopAfterMs: 600, timeoutMs: 15_000, engine },
      );
      add(
        `Stop within ${RUNNER_STOP_TIMEOUT_MS} ms (measured ${r.stopMs ?? "n/a"} ms)`,
        r.state === "Stopped" && r.stopMs !== undefined && r.stopMs <= RUNNER_STOP_TIMEOUT_MS,
        `state=${r.state} stopMs=${r.stopMs}`,
      );
    } catch (e) {
      add("Stop within the timeout", false, String(e).split("\n")[0] ?? "");
    }
  }

  // Processing (Req 18): only the fork provides the module. Canvas is created in the sandbox
  // and Stop ends a sketch that never ends by itself.
  const add = (check: string, passed: boolean, detail = ""): void => {
    out.push({ engine: "fork", check, passed, detail: passed ? "" : detail });
  };
  try {
    const sketch = [
      "from processing import *",
      "def setup():",
      "    size(100, 100)",
      "def draw():",
      "    background(10)",
      "    rect(10, 10, 20, 20)",
      "def mouseClicked():",
      "    print('click')",
      "run()",
      "",
    ].join("\n");
    const r = await runInRunner(browser, servers, { files: [{ name: "main.py", content: sketch }] }, { stopAfterMs: 1500, timeoutMs: 15_000 });
    add("processing: canvas created inside the sandboxed Runner", r.processingCanvases >= 1 && r.engineNote.includes(ENGINE_LABEL.fork), `canvases=${r.processingCanvases} ${r.engineNote}`);
    add(
      `processing: Stop ends the draw loop within ${RUNNER_STOP_TIMEOUT_MS} ms (measured ${r.stopMs ?? "n/a"} ms)`,
      r.state === "Stopped" && r.stopMs !== undefined && r.stopMs <= RUNNER_STOP_TIMEOUT_MS,
      `state=${r.state} stopMs=${r.stopMs} output=${r.output.slice(0, 150)}`,
    );
  } catch (e) {
    add("processing: canvas and Stop", false, String(e).split("\n")[0] ?? "");
  }

  // Archived image mode (Req 19), fork engine (turtle addshape needs it). The "images" are a
  // 1x1 GIF served by the test for any web.archive.org request; nothing leaves the machine.
  const addAsset = (check: string, passed: boolean, detail = ""): void => {
    out.push({ engine: "fork", check, passed, detail: passed ? "" : detail });
  };
  const assetLesson = {
    files: [
      {
        name: "main.py",
        content: "import turtle\nscreen = turtle.Screen()\nscreen.addshape('sprite.png')\nt = turtle.Turtle()\nt.shape('sprite.png')\nprint('done')\n",
      },
    ],
    assetNames: ["sprite.png"],
    assetReferences: [{ name: "sprite.png", url: fixtureAssetUrl(21) }],
  };
  const archiveRequests = (urls: string[]): string[] => urls.filter((u) => u.startsWith("https://web.archive.org/") || u.includes(FIXTURE_ASSET_HOST));
  try {
    const off = await runInRunner(browser, servers, assetLesson, { fakeArchive: "image" });
    addAsset(
      "archived images: mode starts off and no request goes to web.archive.org or an asset address",
      off.imageModeSectionVisible && off.imageModeState.includes("off") && archiveRequests(off.requests).length === 0 && off.observed.kind === "finished normally",
      `state=${off.imageModeState} requests=${archiveRequests(off.requests).join(",")} result=${JSON.stringify(off.observed)} ${off.output.slice(0, 120)}`,
    );
    const on = await runInRunner(browser, servers, assetLesson, { fakeArchive: "image", clickBeforeRun: ["#assets-mode-toggle"] });
    const onReq = archiveRequests(on.requests);
    addAsset(
      "archived images: after opt-in the image is requested as web.archive.org/web/2im_/<asset address> (the latest capture, first attempt)",
      onReq.length === 1 && onReq[0] === `https://web.archive.org/web/2im_/${fixtureAssetUrl(21)}` && on.observed.kind === "finished normally",
      `requests=${onReq.join(",")} result=${JSON.stringify(on.observed)} ${on.output.slice(0, 120)}`,
    );
    const failing = await runInRunner(browser, servers, assetLesson, { fakeArchive: "fail", clickBeforeRun: ["#assets-mode-toggle"] });
    addAsset(
      "archived images: a failed image is named in the output and the program continues",
      failing.output.includes('"sprite.png"') && failing.output.includes("done") && failing.observed.kind === "finished normally",
      `result=${JSON.stringify(failing.observed)} output=${failing.output.slice(0, 200)}`,
    );
    const recorded = await runInRunner(browser, servers, { ...assetLesson, archivedImageMode: true }, { fakeArchive: "image", timeoutMs: 20_000 });
    addAsset(
      "archived images: a link that records the mode opens with it on, and the control to turn it off is shown",
      recorded.imageModeState.includes("on") && recorded.imageModeButton.includes("stop loading archived images"),
      `state=${recorded.imageModeState} button=${recorded.imageModeButton}`,
    );
  } catch (e) {
    addAsset("archived images", false, String(e).split("\n")[0] ?? "");
  }
  // Engine default per type (Req 22.4, 22.6): no construct in these lessons.
  const addDefault = (check: string, passed: boolean, detail = ""): void => {
    out.push({ engine: "fork", check, passed, detail: passed ? "" : detail });
  };
  try {
    const py = await runInRunner(browser, servers, { files: [{ name: "main.py", content: "print('x')\n" }], language: "python" });
    const py3 = await runInRunner(browser, servers, { files: [{ name: "main.py", content: "print('x')\n" }], language: "python3" });
    addDefault("default engine: type python uses the fork, type python3 the stock engine", py.engineNote.includes(ENGINE_LABEL.fork) && py3.engineNote.includes(ENGINE_LABEL.stock), `${py.engineNote} | ${py3.engineNote}`);
  } catch (e) {
    addDefault("default engine per type", false, String(e).split("\n")[0] ?? "");
  }

  // loadImage reaches the archived images (Req 23.1, 23.2). The archive is a stand-in serving a 1x1 GIF.
  const load = RUNTIME_FIXTURES.find((f) => f.name === "processing-loadimage");
  if (load !== undefined) {
    const lesson = { files: load.lesson.files, assetNames: load.lesson.assetNames, assetReferences: load.lesson.assetReferences };
    const touched = (urls: string[]): string[] => urls.filter((u) => u.startsWith("https://web.archive.org/") || u.includes(FIXTURE_ASSET_HOST));
    try {
      const off = await runInRunner(browser, servers, lesson, { fakeArchive: "image", timeoutMs: 25_000 });
      addDefault(
        "loadImage with archived images off: no request, and the message says the lesson needs 1 image that Trinket hosted and names the control",
        off.observed.kind === "finished with a failure" &&
          touched(off.requests).length === 0 &&
          off.output.includes("This lesson needs 1 image that Trinket hosted") &&
          off.output.includes("load archived images from web.archive.org"),
        `requests=${touched(off.requests).join(",")} output=${off.output.slice(0, 300)}`,
      );
      const on = await runInRunner(browser, servers, { ...lesson, archivedImageMode: true }, { fakeArchive: "image", timeoutMs: 25_000 });
      const req = touched(on.requests);
      addDefault(
        "loadImage with archived images on: the archived address is requested and the sketch finishes",
        on.observed.kind === "finished normally" && req.length >= 1 && req.every((u) => u === `https://web.archive.org/web/2im_/${fixtureAssetUrl(11)}`),
        `requests=${req.join(",")} result=${JSON.stringify(on.observed)} output=${on.output.slice(0, 200)}`,
      );
      const failing = await runInRunner(browser, servers, { ...lesson, archivedImageMode: true }, { fakeArchive: "fail", timeoutMs: 25_000 });
      addDefault(
        "loadImage with archived images on and the archive failing: the image is named",
        failing.output.includes("badge.png") && failing.output.includes("web.archive.org"),
        `output=${failing.output.slice(0, 300)}`,
      );
    } catch (e) {
      addDefault("loadImage and archived images", false, String(e).split("\n")[0] ?? "");
    }
  }

  // Real-shape asset addresses survive the replacement link (Req 28.7). Build f087503 dropped every
  // address over 100 characters, so no request was ever made. 21 assets of the real length, mode on,
  // the archive answered here with an opaque image: each used asset must be requested as
  // web.archive.org/web/2im_/<address>, nothing else may be contacted, and the sketch must draw.
  try {
    const assets = Array.from({ length: 21 }, (_, i) => ({ name: `sprite-${i}.png`, url: fixtureAssetUrl(100 + i) }));
    const code = [
      "from processing import *",
      "imgs = []",
      "def setup():",
      "    size(100, 60)",
      ...assets.map((a) => `    imgs.append(loadImage('${a.name}'))`),
      "def draw():",
      "    background(0)",
      "    image(imgs[20], 0, 0, 100, 60)",
      "    print('drew %d images' % len(imgs))",
      "    exit()",
      "run()",
      "",
    ].join("\n");
    const r = await runInRunner(
      browser,
      servers,
      { files: [{ name: "main.py", content: code }], language: "python", assetNames: assets.map((a) => a.name), assetReferences: assets, archivedImageMode: true },
      { fakeArchive: "opaque", engine: "fork", timeoutMs: 30_000 },
    );
    const archive = r.requests.filter((u) => u.startsWith("https://web.archive.org/"));
    const wanted = assets.map((a) => `https://web.archive.org/web/2im_/${a.url}`);
    const direct = r.requests.filter((u) => !u.startsWith("https://web.archive.org/") && u.includes(FIXTURE_ASSET_HOST));
    addDefault(
      "real-length asset addresses, mode on: every used asset is requested from web.archive.org as 2im_/<address> (latest capture first), none directly",
      wanted.every((u) => archive.includes(u)) && archive.every((u) => wanted.includes(u)) && direct.length === 0,
      `archive requests=${archive.length} (wanted ${wanted.length}), direct=${direct.length}, first=${archive[0] ?? "none"}`,
    );
    addDefault(
      "real-length asset addresses, mode on: the sketch finishes and the canvas holds drawn pixels",
      r.observed.kind === "finished normally" && r.processingLitPixels > 1000 && r.output.includes("drew 21 images"),
      `result=${JSON.stringify(r.observed)} lit=${r.processingLitPixels} output=${r.output.slice(0, 200)}`,
    );
  } catch (e) {
    addDefault("real-length asset addresses", false, String(e).split("\n")[0] ?? "");
  }

  // A module that imports main (Req 23.4): the note is shown, Run is still offered, and the run is not special-cased.
  const circ = LESSON_DEFECT_FIXTURES.find((f) => f.name === "circular-import");
  if (circ !== undefined) {
    try {
      const r = await runInRunner(browser, servers, { files: circ.lesson.files }, { timeoutMs: 20_000 });
      addDefault(
        "circular import through main: note shown, Run offered, the run ends in the lesson's own AttributeError",
        /A module imports main \(events\.py\).*also fails in standard Python/.test(r.importsNote) && r.observed.kind === "finished with a failure" && r.observed.errorType === "AttributeError",
        `note=${r.importsNote.slice(0, 120)} result=${JSON.stringify(r.observed)}`,
      );
    } catch (e) {
      addDefault("circular import through main", false, String(e).split("\n")[0] ?? "");
    }
  }
  out.push(...(await runArchiveImageChecks(browser, servers)));
  return out;
}
