/**
 * Measures the first screen of the built page: `npm run verify:first-run` (Req 59, 60, 61).
 *
 *   npm run verify:first-run                      builds the published configuration and measures it
 *   tsx tests/e2e/verify-first-run.ts --legacy --dist <folder>
 *                                                  measures the paste-first page of an older build (commit cc70e0b)
 *
 * For the page at 1440x810 and 390x844 it reports: the words visible in the first viewport before any
 * action, the number of actions (presses) and the seconds from load to a recovered lesson running in
 * the page, and the words visible in the viewport after the press. It checks the visible text with the
 * wording rules (Req 38.8). For the current page it also checks that the real worksheet fills the 14
 * frames, that the orientation lesson answers the emulator's Yaw field (Req 60.4), and that with the
 * proxy refused the bundled demonstration runs and the page names it (Req 59.6).
 *
 * It uses the deployed proxy and the live archive, so the seconds vary with the archive's load: they
 * are one run on one machine. It keeps no lesson text and prints counts and statuses only.
 *
 * With `--screens` it also saves docs/screens/first-run-*.png (the page as a visitor sees it a moment
 * after the press, and at the end) from this build with the deployed proxy.
 */

import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { PROXY_URL } from "../../core/src/product";
import { checkWording } from "../app/wording-rules";
import { ROOT, serveDist } from "./serve-dist";

const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const WORD_LIMIT = 80;
const SCREENS = process.argv.includes("--screens");
const SCREENS_DIR = join(ROOT, "docs", "screens");
const args = process.argv.slice(2);
const legacy = args.includes("--legacy");
const distArg = args.indexOf("--dist") >= 0 ? args[args.indexOf("--dist") + 1] : undefined;

/** Words in text nodes that are painted and inside the viewport. Hidden, clipped and off-screen text is not counted. */
async function visibleWords(page: Page): Promise<{ count: number; text: string }> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const words: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const el = n.parentElement;
      if (el === null || el.closest("script, style, noscript, template, iframe")) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
      let hidden = false;
      for (let p: HTMLElement | null = el; p !== null; p = p.parentElement) {
        if (p.hidden || p.getAttribute("aria-hidden") === "true") hidden = true;
        const cs = getComputedStyle(p);
        if (cs.display === "none" || (p.classList.contains("visually-hidden") && cs.position === "absolute")) hidden = true;
      }
      for (let p: HTMLElement | null = el; p !== null; p = p.parentElement) {
        if (p instanceof HTMLDetailsElement && !p.open && !el.closest("summary")) hidden = true;
      }
      if (hidden) continue;
      const text = n.textContent ?? "";
      if (!/[A-Za-z0-9]/.test(text)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw) {
          words.push(...text.trim().split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)));
          break;
        }
      }
    }
    return { count: words.length, text: words.join(" ") };
  });
}

async function measure(page: Page, origin: string, label: string): Promise<void> {
  const loadStart = Date.now();
  await page.goto(`${origin}/`, { waitUntil: "load" });
  await page.waitForTimeout(400);
  const before = await visibleWords(page);
  console.log(`\n${label}: ${before.count} words visible before any action`);
  let actions = 0;
  const pressed = Date.now();
  if (legacy) {
    await page.locator("#paste-sample").click();
    actions += 1;
    await page.locator(".result-row").first().waitFor({ timeout: 60_000 });
    await page.getByRole("button", { name: /^Recover this lesson/ }).first().click();
    actions += 1;
    await page.locator("#lesson-mount iframe").waitFor({ timeout: 60_000 });
    const run = page.frameLocator("#lesson-mount iframe").locator("#run:not([disabled])");
    await run.waitFor({ timeout: 60_000 });
    await run.click();
    actions += 1;
    await page.locator("#lesson-mount").getByText(/Runner: (running|finished)/).first().waitFor({ timeout: 60_000 });
  } else {
    check(before.count < WORD_LIMIT, `${label}: under ${WORD_LIMIT} words visible before any action (${before.count})`);
    check(await page.locator("#first-run-start").isVisible(), `${label}: the one primary action is in the first viewport`);
    check(await page.locator("#own-embeds-toggle").isVisible(), `${label}: "Paste your own embeds" is one control away`);
    const wording = checkWording(before.text, { strict: true });
    check(wording.length === 0, `${label}: the visible text follows the wording rules${wording.length > 0 ? ` (${wording.join("; ")})` : ""}`);
    await page.locator("#first-run-start").click();
    actions += 1;
    await page.locator("#first-run-lesson").getByText(/Runner: (running|finished)/).first().waitFor({ timeout: 90_000 });
  }
  const shot = async (name: string, fullPage: boolean): Promise<void> => {
    if (!SCREENS || legacy) return;
    mkdirSync(SCREENS_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENS_DIR, `${name}-${page.viewportSize()?.width}x${page.viewportSize()?.height}.png`), fullPage });
  };
  const seconds = (Date.now() - loadStart) / 1000;
  const fromPress = (Date.now() - pressed) / 1000;
  await page.waitForTimeout(800);
  await shot("first-run", false);
  const after = await visibleWords(page);
  console.log(`${label}: ${actions} action(s) to a recovered lesson running; ${seconds.toFixed(1)} s from load, ${fromPress.toFixed(1)} s from the first press; ${after.count} words visible then`);
  if (!legacy) {
    check(actions === 1, `${label}: one action`);
    const wording = checkWording(after.text, { strict: true });
    check(wording.length === 0, `${label}: the text visible after the press follows the wording rules${wording.length > 0 ? ` (${wording.join("; ")})` : ""}`);
    if (SCREENS) {
      await page.locator("#first-run-status").getByText(/embeds read from the archive/).waitFor({ timeout: 5 * 60_000 });
      await page.waitForTimeout(500);
      await shot("first-run-done", true);
    }
  }
}

async function checkRealWorksheet(page: Page, origin: string): Promise<void> {
  await page.goto(`${origin}/`, { waitUntil: "load" });
  await page.locator("#first-run-start").click();
  await page.locator("#first-run-status").getByText(/embeds read from the archive/).waitFor({ timeout: 5 * 60_000 });
  const read = await page.locator(".worksheet-frames li[data-state='read']").count();
  const failed = await page.locator(".worksheet-frames li[data-state='failed']").count();
  console.log(`\nWorksheet: ${read} frames back, ${failed} failed`);
  check(read + failed === 14, "all 14 frames reached a state");
  check(read >= 1, "at least one frame came back");
  check((await page.locator("#first-run-output textarea").count()) >= 1, "the block of replacements is shown at the end");
  check((await page.locator("#first-run-lesson .how").count()) === 1, 'the lesson shows "How it came back"');
  const how = await page.locator("#first-run-lesson .how").innerText();
  check(/stage 1/i.test(how) && /stage 2/i.test(how) && /python engine/i.test(how) && /replacement/i.test(how), "the card names both stages, the engine and the replacement size");
  console.log(how.replace(/\n+/g, " | "));
  check((await page.locator("#first-run-credit").innerText()).includes("CC BY-SA 4.0"), "the attribution is shown");

  // Req 60.5: one real lesson of the sample stops on stock Skulpt and finishes on the fork.
  await page.locator("#engine-compare-start").click();
  const stock = page.locator('.engine-column[data-engine="stock"] .engine-status');
  const fork = page.locator('.engine-column[data-engine="fork"] .engine-status');
  await stock.getByText(/^(error|finished)/).waitFor({ timeout: 90_000 });
  await fork.getByText(/^(error|finished)/).waitFor({ timeout: 90_000 });
  const stockText = await stock.innerText();
  const forkText = await fork.innerText();
  const stockOut = await page.frameLocator('.engine-column[data-engine="stock"] iframe').locator("#output").innerText();
  const forkOut = await page.frameLocator('.engine-column[data-engine="fork"] iframe').locator("#output").innerText();
  console.log(`Two engines, lesson 89715091e4: stock "${stockText}" with output "${stockOut.replace(/\s+/g, " ").trim()}"; fork "${forkText}" with output "${forkOut.replace(/\s+/g, " ").trim()}"`);
  check(stockText === "error" && /TypeError/.test(stockOut), "on stock Skulpt 1.2.0 the lesson stops with a TypeError");
  check(forkText === "finished" && !/Error/.test(forkOut), "on Trinket's fork the same lesson finishes without an error");
  if (SCREENS) {
    mkdirSync(SCREENS_DIR, { recursive: true });
    await page.locator(".engine-compare").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(SCREENS_DIR, "first-run-two-engines-1440x810.png") });
  }

  // Req 60.4: the orientation lesson answers the emulator's Yaw field.
  await page.getByRole("button", { name: "Open lesson cd6cd1ec54" }).click();
  await page.locator("#first-run-lesson").getByText(/Runner: running/).first().waitFor({ timeout: 60_000 });
  const frame = page.frameLocator("#demo-slot iframe");
  await frame.locator("#imu-yaw").waitFor({ timeout: 30_000 });
  const lit = async (): Promise<number[]> =>
    frame.locator("[data-led]").evaluateAll((cells) =>
      cells.flatMap((c, i) => (getComputedStyle(c).backgroundColor.replace(/[^\d,]/g, "").split(",").slice(0, 3).some((v) => Number(v) > 40) ? [i] : [])),
    );
  await page.waitForTimeout(1500);
  const first = await lit();
  await frame.locator("#imu-yaw").fill("90");
  await frame.locator("#imu-yaw").dispatchEvent("change");
  await page.waitForTimeout(2500);
  const second = await lit();
  await frame.locator("#imu-yaw").fill("200");
  await frame.locator("#imu-yaw").dispatchEvent("change");
  await page.waitForTimeout(2500);
  const third = await lit();
  if (SCREENS) {
    mkdirSync(SCREENS_DIR, { recursive: true });
    await page.locator("#demo-frame").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(SCREENS_DIR, "first-run-orientation-1440x810.png") });
  }
  console.log(`Orientation lesson: lit pixels at Yaw 0: ${first.length}, at Yaw 90: ${second.length}, at Yaw 200: ${third.length}`);
  check(second.some((i) => !first.includes(i)), "setting Yaw to 90 lights a pixel that was dark");
  check(third.some((i) => !second.includes(i)), "setting Yaw to 200 lights another pixel that was dark");
}

async function checkFallback(browser: import("@playwright/test").Browser, origin: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 810 } });
  if (PROXY_URL !== undefined) await context.route(`${new URL(PROXY_URL).origin}/**`, (r) => r.abort("failed"));
  const page = await context.newPage();
  await page.goto(`${origin}/`, { waitUntil: "load" });
  await page.locator("#first-run-start").click();
  await page.locator("#first-run-status").getByText(/bundled demonstration/).waitFor({ timeout: 60_000 });
  const said = await page.locator("#first-run-status").innerText();
  console.log(`\nFallback: ${said}`);
  check(/written for this project/.test(said) && /couldn't be read/.test(said), "the page says which one is showing and why");
  await page.locator("#demo-stages-mount").getByText(/done/).first().waitFor({ timeout: 60_000 });
  check((await page.locator("#first-run-start").innerText()) === "Try the real worksheet again", "a control offers the real worksheet again");
  const wording = checkWording(said, { strict: true });
  check(wording.length === 0, "the fallback sentence follows the wording rules");
  await context.close();
}

async function main(): Promise<void> {
  if (!legacy) execSync("npm run build", { cwd: ROOT, stdio: "ignore", env: { ...process.env, VITE_PROXY_URL: "" } });
  const served = await serveDist(distArg !== undefined ? { distDir: distArg } : {});
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[1440, 810], [390, 844]] as const) {
      const context = await browser.newContext({ viewport: { width: w, height: h } });
      const page = await context.newPage();
      await measure(page, served.origin, `${legacy ? "before" : "after"} ${w}x${h}`);
      await context.close();
    }
    if (!legacy) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 810 } });
      await checkRealWorksheet(await context.newPage(), served.origin);
      await context.close();
      await checkFallback(browser, served.origin);
    }
  } finally {
    await browser.close();
    await served.close();
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
    process.exit(1);
  }
  console.log("\nAll checks passed.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
