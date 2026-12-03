/**
 * Evidence for one lesson, for the fidelity auditor agent (`.kiro/agents/fidelity-auditor.json`).
 *
 *   npm run audit:lesson -- <capture page .html | lesson .py | fixture name> [--type python3] [--images]
 *
 * Reads the lesson (a capture page in the `trinketObject` shape, a plain Python file, or the name of a
 * fixture under tests/fixtures/), predicts its fidelity class with the same classifier the app uses, runs it
 * in the built Runner (`dist/`, run `npm run build` first) under the stock engine and the fork, in headless
 * Chromium, and prints one JSON object: prediction, engine the Runner would choose, and what each engine
 * observably did. The archive is never contacted: every web.archive.org request is refused.
 * Nothing is written to the repository.
 */

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { extractLesson } from "../../core/src/extract";
import { chooseEngine, classifyLessonFidelity, scanConstructs } from "../../core/src/fidelity";
import { serveRunner, runInRunner } from "./runner-session";
import { ROOT } from "./runtime-measure";

function resolveInput(arg: string): string | undefined {
  const candidates = [
    resolve(arg),
    join(ROOT, "tests", "fixtures", "runtime", "captures", `${arg}.html`),
    join(ROOT, "tests", "fixtures", "captures", `${arg}.html`),
  ];
  return candidates.find((c) => existsSync(c));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const typeIdx = args.indexOf("--type");
  const typeOverride = typeIdx >= 0 ? args[typeIdx + 1] : undefined;
  const target = args.find((a, i) => !a.startsWith("--") && (typeIdx < 0 || i !== typeIdx + 1));
  if (target === undefined) {
    console.error("usage: audit-lesson <capture .html | lesson .py | fixture name> [--type python3]");
    process.exit(2);
  }
  const file = resolveInput(target);
  if (file === undefined) {
    console.error(`no such file or fixture: ${target}`);
    process.exit(2);
  }
  const text = readFileSync(file, "utf8");
  let files: { name: string; content: string }[];
  let language = typeOverride ?? "python";
  let assetNames: string[] = [];
  let assetReferences: { name: string; url: string }[] = [];
  let title = target;
  if (file.endsWith(".py")) {
    files = [{ name: "main.py", content: text }];
  } else {
    const r = extractLesson(text);
    if (!r.ok) {
      console.log(JSON.stringify({ input: target, extracted: false, error: r.error }, null, 2));
      return;
    }
    files = r.lesson.files;
    language = typeOverride ?? r.lesson.language;
    assetNames = r.lesson.assetNames;
    assetReferences = r.lesson.assetReferences;
    title = r.lesson.name || target;
  }
  const verdict = classifyLessonFidelity({ files, language, assetNames, assetReferences });
  const code = files.map((f) => f.content).join("\n");
  const chosen = chooseEngine(scanConstructs(code), language);

  const servers = await serveRunner();
  const browser = await chromium.launch();
  const observed: Record<string, unknown> = {};
  try {
    for (const engine of ["stock", "fork"] as const) {
      const r = await runInRunner(
        browser,
        servers,
        { files, name: title, language, assetNames, assetReferences },
        { engine, fakeArchive: "fail", timeoutMs: 20_000 },
      );
      observed[engine] = {
        result: r.observed,
        outputHead: r.output.slice(0, 400),
        turtleCanvases: r.turtleCanvases,
        processingCanvases: r.processingCanvases,
        cspViolations: r.cspViolations.length,
      };
    }
  } finally {
    await browser.close();
    servers.close();
  }
  const forChosen = observed[chosen.engine] as { result: { kind: string } };
  const agrees =
    verdict.fidelityClass === "cannot run here"
      ? forChosen.result.kind !== "finished normally" || !verdict.runOffered
      : forChosen.result.kind === "finished normally";
  console.log(
    JSON.stringify(
      {
        input: target,
        extracted: true,
        title,
        language,
        files: files.map((f) => ({ name: f.name, lines: f.content.split("\n").length })),
        assets: assetNames.length,
        predicted: { class: verdict.fidelityClass, runOffered: verdict.runOffered, causes: verdict.causes, notes: verdict.notes },
        engineChosenByRunner: chosen.engine,
        observed,
        predictionAgreesWithChosenEngine: agrees,
        caveat: "One lesson, headless Chromium, archive refused. Not a rate and not a statement about the original on Trinket.",
      },
      null,
      2,
    ),
  );
}

void main();
