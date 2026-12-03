/**
 * Regression checks for each shipped engine (task 22.4, Req 16.7, 16.9).
 * Original lessons written for this project. Each check runs through the built Runner
 * under the stock engine and under the fork engine; the fork variant adds one line that
 * only the fork runs (an integer turtle colour), which is how the Runner is made to pick it.
 */

import type { Browser } from "@playwright/test";
import type { EngineName } from "../../core/src/engine-report";
import { RUNNER_STOP_TIMEOUT_MS } from "../../core/src/limits";
import { ENGINE_LABEL } from "../../core/src/fidelity";
import { runInRunner, type RunnerServers } from "./runner-session";

export interface RegressionResult {
  engine: EngineName;
  check: string;
  passed: boolean;
  detail: string;
}

const FORK_LINES = "import turtle\nturtle.Turtle().color(255, 0, 0)\n";

function forEngine(engine: EngineName, code: string): string {
  return engine === "fork" ? FORK_LINES + code : code;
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
          { name: "main.py", content: forEngine(engine, "import helper\nprint(helper.greet('x'))\n") },
          { name: "helper.py", content: "def greet(n):\n    return 'hello ' + n\n" },
        ],
      });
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
          { name: "main.py", content: forEngine(engine, "f = open('data.txt')\nprint(f.read().strip())\nf.close()\n") },
          { name: "data.txt", content: "from a lesson file\n" },
        ],
      });
      add("open() of a lesson file", r.observed.kind === "finished normally" && r.output.includes("from a lesson file"), JSON.stringify(r.observed) + r.output.slice(0, 120));
    } catch (e) {
      add("open() of a lesson file", false, String(e).split("\n")[0] ?? "");
    }

    try {
      const r = await runInRunner(
        browser,
        servers,
        { files: [{ name: "main.py", content: forEngine(engine, "name = input('Your name? ')\nprint('hi ' + name)\n") }] },
        { inputs: ["Ada"] },
      );
      add("input() prompting", r.observed.kind === "finished normally" && r.output.includes("hi Ada"), JSON.stringify(r.observed) + r.output.slice(0, 120));
    } catch (e) {
      add("input() prompting", false, String(e).split("\n")[0] ?? "");
    }

    try {
      const r = await runInRunner(
        browser,
        servers,
        { files: [{ name: "main.py", content: forEngine(engine, "n = 0\nwhile True:\n    n = n + 1\n") }] },
        { stopAfterMs: 600, timeoutMs: 15_000 },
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
    assetReferences: [{ name: "sprite.png", url: "https://assets.example.invalid/uploads/sprite.png" }],
  };
  const archiveRequests = (urls: string[]): string[] => urls.filter((u) => u.startsWith("https://web.archive.org/") || u.includes("assets.example.invalid"));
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
      "archived images: after opt-in the image is requested as web.archive.org/web/<timestamp>im_/<asset address>",
      onReq.length === 1 && onReq[0] === "https://web.archive.org/web/20200102030405im_/https://assets.example.invalid/uploads/sprite.png" && on.observed.kind === "finished normally",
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
  return out;
}
