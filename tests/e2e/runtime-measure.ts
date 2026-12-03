/**
 * Engine measurement: runs lesson code under each engine in a real browser page
 * (tests/e2e/harness/). Used by `verify-app.ts --runtime` (npm run verify:runtime).
 *
 * The Stock_Engine is app/public/vendor/skulpt/. The Fork_Engine candidate
 * (trinketapp/skulpt-dist 0.11.1.34, processing.sk, Processing.js) is read from the
 * gitignored scripts/.cache/ unless it has been vendored (task 22.2).
 */

import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "@playwright/test";
import type { EngineName, ObservedResult } from "../../core/src/engine-report";
import { scanConstructs } from "../../core/src/fidelity";
import { futureFor, languageRulesFor, type RulesName } from "../../core/src/language-rules";

export const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const CACHE = join(ROOT, "scripts", ".cache");

/** URL prefix -> directory. Only these are served. */
export function engineMounts(): Record<string, string> {
  const vendored = join(ROOT, "app", "public", "vendor", "skulpt-dist");
  const vendoredProc = join(ROOT, "app", "public", "vendor", "processing-sk");
  const forkDir = existsSync(vendored) ? vendored : join(CACHE, "fork-src");
  return {
    "/harness/": join(ROOT, "tests", "e2e", "harness"),
    "/engine/stock/": join(ROOT, "app", "public", "vendor", "skulpt"),
    "/engine/fork/": forkDir,
    "/engine/processing-js/": existsSync(vendoredProc) ? vendoredProc : join(CACHE, "processing-js-src"),
    "/engine/processing-sk/": existsSync(vendoredProc) ? vendoredProc : join(CACHE, "processing-src"),
  };
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

export async function serveHarness(): Promise<{ server: Server; origin: string }> {
  const mounts = engineMounts();
  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://x");
      const path = decodeURIComponent(url.pathname);
      const prefix = Object.keys(mounts).find((p) => path.startsWith(p));
      if (prefix === undefined) {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
      const base = mounts[prefix]!;
      const file = normalize(join(base, path.slice(prefix.length)));
      if (!file.startsWith(base + sep) || !existsSync(file) || !statSync(file).isFile()) {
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
  const origin = await new Promise<string>((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      if (a === null || typeof a === "string") return fail(new Error("no address"));
      ok(`http://127.0.0.1:${a.port}`);
    });
  });
  return { server, origin };
}

export interface Measurement {
  result: ObservedResult;
  output: string;
  canvasCount: number;
  engineVersion: string;
}

export interface MeasureOptions {
  inputs?: string[];
  python2?: boolean;
  /**
   * Language rules for the run (core/src/language-rules.ts). `"by-type"` applies the rule the
   * Runner applies (the lesson type and the first lines of the main file). Unset: the engine's
   * own Python 3 flags, as every measurement before the rules existed.
   */
  rules?: RulesName | "by-type";
  /** Lesson type, used with `rules: "by-type"`. Default `python`. */
  type?: string;
  /** Skulpt yieldLimit in ms; null disables yielding. Default is the Runner's 100. */
  yieldLimit?: number | null;
  /** Do not give processing.sk a canvas container (Sk.canvas unset). */
  noCanvas?: boolean;
  timeoutMs?: number;
}

/** Engine version text: stable, recorded in the table. */
export const ENGINE_VERSION: Record<EngineName, string> = {
  stock: "Skulpt 1.2.0",
  fork: "trinketapp/skulpt-dist 0.11.1.34",
};

export async function measure(
  browser: Browser,
  origin: string,
  engine: EngineName,
  files: { name: string; content: string }[],
  main: string,
  options: MeasureOptions = {},
): Promise<Measurement> {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${origin}/harness/harness.html?engine=${engine}`);
    const timeoutMs = options.timeoutMs ?? 15_000;
    let future: Record<string, unknown> | undefined;
    if (options.rules !== undefined) {
      const presets = await page.evaluate(async () => {
        const w = window as unknown as { enginePresets(): Promise<{ python2: Record<string, unknown>; python3: Record<string, unknown> }> };
        return await w.enginePresets();
      });
      const mainSource = files.find((f) => f.name === main)?.content ?? "";
      const name = options.rules === "by-type" ? languageRulesFor(options.type ?? "python", mainSource).name : options.rules;
      future = futureFor(presets, name, { needsPython3Switch: scanConstructs(files.map((f) => f.content).join("\n")).includes("fstring-literal") });
    }
    const raw = await page.evaluate(
      async ({ files, main, opts }) => {
        const w = window as unknown as {
          runLesson(f: unknown, m: string, o: unknown): Promise<Record<string, unknown>>;
        };
        return await w.runLesson(files, main, opts);
      },
      { files, main, opts: { inputs: options.inputs ?? [], python2: options.python2 === true, timeoutMs, yieldLimit: options.yieldLimit, noCanvas: options.noCanvas === true, future } },
    );
    const kind = raw["result"] as ObservedResult["kind"];
    const result: ObservedResult =
      kind === "finished with a failure"
        ? { kind, errorType: String(raw["errorType"]), message: String(raw["message"]) }
        : { kind };
    return {
      result,
      output: String(raw["output"] ?? ""),
      canvasCount: Number(raw["canvasCount"] ?? 0),
      engineVersion: ENGINE_VERSION[engine],
    };
  } finally {
    await context.close();
  }
}

export async function launch(): Promise<Browser> {
  return chromium.launch();
}
