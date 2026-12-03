/**
 * Takes the screenshots in docs/screens/ with Playwright (Req 30.10): `npm run screens`.
 * Needs a build first (the script builds it). Every lesson shown is a fixture or the bundled
 * demonstration; nothing is fetched from the archive (web.archive.org requests are refused).
 *
 * Scenes, each at 1280x800 and 390x844:
 *   first-screen          the page as a visitor first sees it (viewport only)
 *   demo-finished         after "Watch a demonstration" (full page)
 *   real-id-waiting       an indexed real ID, selected, waiting for the manual paste (full page)
 *   cannot-run            a capture whose lesson cannot run here, read through the manual steps (full page)
 *   notes-lesson          a python3 capture: runs with notes (full page)
 *   runner-standalone     the Runner opened from the demonstration's replacement link, after Run (full page)
 */

import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { ROOT, serveDist } from "./serve-dist";

const OUT = join(ROOT, "docs", "screens");
const SIZES = [
  { tag: "1280x800", width: 1280, height: 800 },
  { tag: "390x844", width: 390, height: 844 },
] as const;
const CAPTURES = join(ROOT, "tests", "fixtures", "captures");
const REAL_ID = "https://trinket.io/embed/python/003d561957";
const REAL_ID_PY3 = "https://trinket.io/embed/python3/003b3f819e";

async function lookUp(page: Page, text: string): Promise<void> {
  await page.locator("#paste-input").fill(text);
  await page.locator("#paste-submit").click();
  await page.locator(".result-row").first().waitFor();
}

async function manualCapture(page: Page, fixtureFile: string): Promise<void> {
  const area = page.locator(".lesson-panel textarea").first();
  await area.waitFor();
  // A paste event with the capture text, as the browser sends it when the visitor pastes.
  await area.evaluate((el, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text as string);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, readFileSync(join(CAPTURES, fixtureFile), "utf8"));
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const served = await serveDist();
  const browser = await chromium.launch();
  const failures: string[] = [];
  try {
    for (const size of SIZES) {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
      // Nothing may reach the archive while taking screenshots.
      await context.route("https://web.archive.org/**", (r) => r.abort("failed"));
      await context.route("https://archive.org/**", (r) => r.abort("failed"));
      const snap = async (page: Page, name: string, fullPage: boolean): Promise<void> => {
        await page.waitForTimeout(900); // let the frame finish lighting up
        await page.screenshot({ path: join(OUT, `${name}-${size.tag}.png`), fullPage });
        const overflow = await page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth");
        if (overflow) failures.push(`${name}-${size.tag}: the page scrolls sideways`);
        console.log(`saved ${name}-${size.tag}.png`);
      };

      // 1. first screen
      let page = await context.newPage();
      await page.goto(`${served.origin}/`);
      await page.locator("#demo-start").waitFor();
      await snap(page, "first-screen", false);

      // 2. demonstration finished
      await page.locator("#demo-start").click();
      await page.locator('#demo-stages-mount [data-stage="link"][data-state="done"]').waitFor({ timeout: 60_000 });
      await page.locator('#demo-stages-mount [data-stage="run"][data-state="done"]').waitFor({ timeout: 60_000 });
      const replacement = await page.locator("#demo-mount .replacement textarea").first().inputValue();
      await snap(page, "demo-finished", true);

      // 3. a real indexed ID waiting for the manual paste
      page = await context.newPage();
      await page.goto(`${served.origin}/`);
      await lookUp(page, REAL_ID);
      await page.getByRole("button", { name: /Recover this lesson/ }).first().click();
      await page.locator(".manual-steps").waitFor();
      await snap(page, "real-id-waiting", true);

      // 4. a lesson that cannot run here (a fixture capture pasted for a real indexed ID)
      await manualCapture(page, "unsupported-import-lesson.html");
      await page.locator(".fidelity-note").waitFor();
      await snap(page, "cannot-run", true);

      // 5. a python3 lesson: runs with notes
      page = await context.newPage();
      await page.goto(`${served.origin}/`);
      await lookUp(page, REAL_ID_PY3);
      await page.getByRole("button", { name: /Recover this lesson/ }).first().click();
      await manualCapture(page, "python3-lesson.html");
      await page.locator(".fidelity-note").waitFor();
      await snap(page, "notes-lesson", true);

      // 6. the standalone Runner, opened from the demonstration's replacement link
      page = await context.newPage();
      await page.goto(replacement);
      await page.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
      await page.locator("#run").click();
      await page.locator("#run-state", { hasText: /^Finished$/ }).waitFor({ timeout: 30_000 });
      await snap(page, "runner-standalone", true);

      await context.close();
    }
  } finally {
    await browser.close();
    await served.close();
  }
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
  }
}

void main();
