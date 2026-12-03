/**
 * The single end-to-end check (Req 15.4, 31.4): paste a fixture embed, see `recoverable`, supply the fixture
 * capture through the Manual adapter, run the lesson, read the Replacement_URL, open it in a fresh page and
 * confirm that no request for lesson data was made. Serves dist/ with the fixtures' sample index at /index/.
 * Every lesson here is a fixture written for this project.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FIXTURES } from "../fixtures/index";
import { ROOT, serveDist, type DistServer } from "./serve-dist";
import { openPaste } from "./open-paste";

const fx = FIXTURES.find((f) => f.name === "print-lesson")!;
let served: DistServer;

test.beforeAll(async () => {
  served = await serveDist({ indexDir: join(ROOT, "tests", "fixtures", "index") });
});
test.afterAll(async () => {
  await served.close();
});

test("paste, recover, run, replace, reopen", async ({ page, browser }) => {
  // The archive must never be reached.
  await page.route(/https:\/\/(web\.)?archive\.org\/.*/, (r) => r.abort("failed"));

  await page.goto(`${served.origin}/`);
  await openPaste(page);
  await page.locator("#paste-input").fill(`Intro\n<iframe src="${fx.originalUrl}"></iframe>\nMore`);
  await page.locator("#paste-submit").click();
  const row = page.locator(".result-row").first();
  await expect(row.locator(".status-word")).toHaveText("recoverable");

  await row.getByRole("button", { name: /Recover this lesson/ }).click();
  const area = page.locator(".lesson-panel textarea").first();
  await area.waitFor();
  const capture = readFileSync(join(ROOT, "tests", "fixtures", "captures", fx.captureFile), "utf8");
  await area.evaluate((el, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text as string);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, capture);
  await expect(page.locator(".lesson-panel").getByText(/Lesson found:/)).toBeVisible();

  const runner = page.frameLocator(".lesson-panel iframe");
  await runner.locator("#run:not([disabled])").click({ timeout: 30_000 });
  await expect(runner.locator("#run-state")).toHaveText("Finished", { timeout: 30_000 });
  await expect(runner.locator("#output")).toContainText(fx.expectedOutput!.trim());

  const link = await page.locator(".lesson-panel .replacement textarea").first().inputValue();
  expect(link).toContain("/runner.html#");
  expect(await page.locator(".lesson-panel .replacement textarea").nth(1).inputValue()).toContain("<iframe");

  // A fresh context opens the link: the lesson comes from the link alone.
  const fresh = await browser.newContext();
  const requests: string[] = [];
  fresh.on("request", (r) => requests.push(new URL(r.url()).pathname + new URL(r.url()).host));
  const page2 = await fresh.newPage();
  await page2.goto(link);
  await page2.locator("#run:not([disabled])").click({ timeout: 30_000 });
  await expect(page2.locator("#run-state")).toHaveText("Finished", { timeout: 30_000 });
  await expect(page2.locator("#output")).toContainText(fx.expectedOutput!.trim());
  const lessonData = requests.filter((u) => /\/index\/|\/demo\/|capture|archive\.org/.test(u));
  expect(lessonData).toEqual([]);
  await fresh.close();
});
