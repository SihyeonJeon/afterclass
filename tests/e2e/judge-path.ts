/**
 * The last step of the judge path, for the release checker agent (`.kiro/agents/release-checker.json`):
 * serve this checkout's `dist/` (build first), open the first screen in headless Chromium, press
 * "Watch a demonstration", and report what the page shows. Prints one JSON object. Nothing leaves the machine
 * (every request outside the local server is refused) and nothing is written.
 *
 *   npm run check:judge-path
 */

import { chromium } from "@playwright/test";
import { serveDist } from "./serve-dist";

async function main(): Promise<void> {
  const served = await serveDist();
  const browser = await chromium.launch();
  const report: Record<string, unknown> = {};
  let failed = false;
  try {
    for (const size of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ viewport: size });
      const foreign: string[] = [];
      await context.route("**/*", (r) => {
        if (r.request().url().startsWith(served.origin)) return r.continue();
        foreign.push(r.request().url());
        return r.abort("blockedbyclient");
      });
      const page = await context.newPage();
      await page.goto(`${served.origin}/`);
      const title = await page.title();
      const deadAtStart = await page.locator("#demo-frame").getAttribute("data-state");
      await page.locator("#demo-start").click();
      let finished = true;
      try {
        await page.locator('#demo-stages-mount [data-stage="run"][data-state="done"]').waitFor({ timeout: 45_000 });
        await page.locator('#demo-stages-mount [data-stage="link"][data-state="done"]').waitFor({ timeout: 15_000 });
        await page.waitForTimeout(900);
      } catch {
        finished = false;
      }
      const stages = await page.locator("#demo-stages-mount [data-stage]").evaluateAll((l) => l.map((e) => `${(e as HTMLElement).dataset.stage}=${(e as HTMLElement).dataset.state}`));
      const box = await page.locator("#demo-frame").boundingBox();
      const frameState = await page.locator("#demo-frame").getAttribute("data-state");
      const hasRunner = (await page.locator("#demo-frame iframe").count()) === 1;
      const visible = box !== null && box.y >= -2 && box.y < size.height - 80;
      const ok = finished && deadAtStart === "dead" && frameState === "lit" && hasRunner && visible && foreign.length === 0;
      if (!ok) failed = true;
      report[`${size.width}x${size.height}`] = { title, frameAtStart: deadAtStart, finished, stages, frameAfter: frameState, frameHoldsRunner: hasRunner, frameInViewport: visible, requestsOutsideServer: foreign.length, ok };
      await context.close();
    }
  } finally {
    await browser.close();
    await served.close();
  }
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = failed ? 1 : 0;
}

void main();
