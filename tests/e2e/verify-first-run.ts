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
/** Console messages about the permissions policy (a frame asking for focus without a press), from every page checked. */
const policyMessages: string[] = [];
const watchConsole = (page: Page): void => {
  page.on("console", (m) => {
    if (/permissions policy/i.test(m.text())) policyMessages.push(m.text());
  });
};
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

/** True when the whole box of the element is inside the viewport (iframes included: Playwright reports page coordinates). */
async function inViewport(page: Page, target: import("@playwright/test").Locator): Promise<{ inside: boolean; box: string }> {
  const box = await target.boundingBox();
  const size = page.viewportSize();
  if (box === null || size === null) return { inside: false, box: "no box" };
  const inside = box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height;
  return { inside, box: `x ${Math.round(box.x)}, y ${Math.round(box.y)}, ${Math.round(box.width)}x${Math.round(box.height)} in ${size.width}x${size.height}` };
}

/** Lit cells of the LED matrix of the first-screen frame (a cell is lit when one colour channel is above 40). */
async function litCells(page: Page): Promise<number[]> {
  return page
    .frameLocator("#demo-slot iframe")
    .locator("[data-led]")
    .evaluateAll((cells) =>
      cells.flatMap((c, i) => (getComputedStyle(c).backgroundColor.replace(/[^\d,]/g, "").split(",").slice(0, 3).some((v) => Number(v) > 40) ? [i] : [])),
    );
}

const RESULT_SECONDS = 10;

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
    // The result is in view: the LED matrix (and, on a wide screen, the joystick) inside the viewport, lit pixels within N seconds.
    const matrix = page.frameLocator("#demo-slot iframe").locator("#sense-hat-matrix");
    await matrix.waitFor({ state: "visible", timeout: 30_000 });
    const litStart = Date.now();
    let lit: number[] = [];
    while (Date.now() - litStart < RESULT_SECONDS * 1000 && lit.length === 0) {
      lit = await litCells(page);
      if (lit.length === 0) await page.waitForTimeout(250);
    }
    const litSeconds = (Date.now() - pressed) / 1000;
    check(lit.length > 0, `${label}: lit pixels on the matrix (${lit.length}) within ${RESULT_SECONDS} s of the lesson running (${litSeconds.toFixed(1)} s from the press)`);
    const m = await inViewport(page, matrix);
    console.log(`${label}: matrix box ${m.box}`);
    check(m.inside, `${label}: the whole LED matrix is inside the viewport after the press`);
    if (page.viewportSize()!.width >= 1000) {
      const j = await inViewport(page, page.frameLocator("#demo-slot iframe").locator(".stick"));
      console.log(`${label}: joystick box ${j.box}`);
      check(j.inside, `${label}: the joystick is inside the viewport too`);
      const code = await page.frameLocator("#demo-slot iframe").locator("#editor-host").boundingBox();
      const mb = await matrix.boundingBox();
      check(code !== null && mb !== null && mb.x > code.x, `${label}: the matrix sits beside the code`);
    } else {
      const code = await page.frameLocator("#demo-slot iframe").locator("#editor-host").boundingBox();
      const mb = await matrix.boundingBox();
      check(code !== null && mb !== null && mb.y < code.y, `${label}: the matrix comes ahead of the code`);
    }
    // The progress reads at a glance: a bar and a count in view.
    const bar = page.locator("progress.worksheet-bar");
    const count = await page.locator(".worksheet-status").first().innerText();
    check((await inViewport(page, bar)).inside && /^\d+ of 14 (back|read)/.test(count), `${label}: the progress bar and count are in view ("${count}")`);
    // The heading of the running lesson isn't a bare number.
    const heading = (await page.frameLocator("#demo-slot iframe").locator("#lesson-title").innerText()).trim();
    console.log(`${label}: lesson heading "${heading}"`);
    check(!/^\d+$/.test(heading) && /^Lesson [0-9a-f]{10}/.test(heading), `${label}: the lesson heading isn't a bare number`);
    // The strip of the two stages is in view, its numbers are the card's.
    const strip = page.locator(".how-strip");
    const stripText = (await strip.innerText()).replace(/\s+/g, " ");
    console.log(`${label}: strip "${stripText}"`);
    check(/Found: capture of \d{1,2} \w+ \d{4} on the Internet Archive/.test(stripText) && /Read: \d+ files?/.test(stripText) && /Running: .+/.test(stripText) && /Replacement: [\d,]+ characters/.test(stripText), `${label}: the strip holds Found, Read, Running and Replacement from this lesson`);
    const stripWording = checkWording(stripText, { strict: true });
    check(stripWording.length === 0, `${label}: the strip follows the wording rules`);
    const cardText = await page.locator("#first-run-lesson .how").innerText();
    const size = /Replacement: ([\d,]+) characters/.exec(stripText)?.[1];
    check(size !== undefined && cardText.includes(`${size} of`), `${label}: the strip's replacement size (${size}) is the card's`);
    if (page.viewportSize()!.width >= 1000) check((await inViewport(page, strip)).inside, `${label}: the strip is in view next to the running lesson`);
    else check((await strip.boundingBox())!.y < (await matrix.boundingBox())!.y, `${label}: the strip sits above the result`);
    await page.getByRole("button", { name: "Show the full How it came back card" }).click();
    const cardHeading = page.locator("#first-run-lesson .how h4");
    let cardInView = false;
    for (let i = 0; i < 40 && !cardInView; i += 1) {
      await page.waitForTimeout(250);
      cardInView = (await inViewport(page, cardHeading)).inside;
    }
    check(cardInView, `${label}: "Full card" brings the whole card into view`);
    await page.evaluate(() => (document.querySelector(".first-side") as HTMLElement).scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior }));
    await page.waitForTimeout(300);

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

  // Req 60.5: one real lesson of the sample stops on stock Skulpt and finishes on the fork. One press.
  await checkTwoEngines(page, "1440x810", true);

  // Req 60.4: "Tilt the board" opens the orientation lesson, runs it and moves Yaw; the lit pixel moves.
  await page.locator("#tilt-start:not([disabled])").click();
  const frame = page.frameLocator("#demo-slot iframe");
  await frame.locator("#imu-yaw").waitFor({ timeout: 60_000 });
  await page.locator("#first-run-lesson").getByText(/Runner: running/).first().waitFor({ timeout: 60_000 });
  // Sample the yaw field and the lit cells together until Yaw 200 has been on for 3 s. The lit cells add up, so
  // a cell lit at Yaw 90 that was dark at Yaw 0 is the lesson following the field.
  const samples: Array<{ yaw: string; lit: number[] }> = [];
  const yawStart = Date.now();
  let at200 = 0;
  while (Date.now() - yawStart < 60_000 && !(at200 > 0 && Date.now() - at200 > 3000)) {
    const yaw = await frame.locator("#imu-yaw").inputValue();
    const lit = await litCells(page);
    // A sample counts only when the field held the same value before and after the read of the cells.
    if ((await frame.locator("#imu-yaw").inputValue()) === yaw) samples.push({ yaw, lit });
    if (yaw === "200" && at200 === 0) at200 = Date.now();
    await page.waitForTimeout(200);
  }
  const litWhile = (yaw: string): number[] => [...new Set(samples.filter((x) => x.yaw === yaw).flatMap((x) => x.lit))];
  const first = litWhile("0");
  const second = litWhile("90");
  const third = litWhile("200");
  const yawAfterFirst = samples.some((x) => x.yaw === "90") ? "90" : (samples.at(-1)?.yaw ?? "none");
  const said = await page.locator("#first-run-status").innerText();
  const yawBox = await inViewport(page, frame.locator("#imu-yaw"));
  if (SCREENS) {
    mkdirSync(SCREENS_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENS_DIR, "first-run-orientation-1440x810.png") });
  }
  console.log(`Tilt the board: Yaw field ${yawAfterFirst} after the first step; lit pixels before ${first.length}, at Yaw 90: ${second.length}, at Yaw 200: ${third.length}; the page said "${said}"`);
  check(first.length > 0 && yawAfterFirst === "90", "one press on \"Tilt the board\" ran the lesson and set the Yaw field to 90 by itself");
  check(second.some((i) => !first.includes(i)), "at Yaw 90 a pixel is lit that was dark");
  check(third.some((i) => !second.includes(i)), "at Yaw 200 another pixel is lit that was dark");
  check(/emulated/.test(said) && yawBox.inside, "the page labels the values emulated and the Yaw field is in view");
}


/** Both engines on one lesson: outcome lines under each status, panes inside the viewport (side by side wide, stacked narrow). */
async function checkTwoEngines(page: Page, label: string, wide: boolean): Promise<void> {
  await page.locator("#engine-compare-start:not([disabled])").click();
  const stock = page.locator('.engine-column[data-engine="stock"] .engine-status');
  const fork = page.locator('.engine-column[data-engine="fork"] .engine-status');
  await stock.getByText(/^(error|finished)/).waitFor({ timeout: 90_000 });
  await fork.getByText(/^(error|finished)/).waitFor({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  const stockText = await stock.innerText();
  const forkText = await fork.innerText();
  const stockLine = page.locator('.engine-column[data-engine="stock"] .engine-outcome');
  const forkLine = page.locator('.engine-column[data-engine="fork"] .engine-outcome');
  const stockOut = await stockLine.innerText();
  const forkOut = await forkLine.innerText();
  console.log(`${label} two engines, lesson 89715091e4: stock "${stockText}" line "${stockOut.replace(/\s+/g, " ").trim()}"; fork "${forkText}" line "${forkOut.replace(/\s+/g, " ").trim()}"`);
  check(/^error/.test(stockText) && /^Error: .*TypeError/.test(stockOut), `${label}: on stock Skulpt 1.2.0 the line under the status holds the TypeError`);
  check(forkText === "finished" && /^Printed: \S/.test(forkOut) && !/Error/.test(forkOut), `${label}: on Trinket's fork the line under the status holds what the lesson printed`);
  const wording = checkWording(`${stockOut}\n${forkOut}`, { strict: true });
  check(wording.length === 0, `${label}: the outcome lines follow the wording rules${wording.length > 0 ? ` (${wording.join("; ")})` : ""}`);
  for (const kind of ["stock", "fork"] as const) {
    const col = page.locator(`.engine-column[data-engine="${kind}"]`);
    const st = await col.locator(".engine-status").boundingBox();
    const ol = await col.locator(".engine-outcome").boundingBox();
    const fr = await col.locator("iframe").boundingBox();
    check(st !== null && ol !== null && fr !== null && ol.y >= st.y + st.height - 2 && ol.y + ol.height <= fr.y + 2, `${label}: ${kind} outcome line sits right under its status, above the pane`);
    if (wide) check((await inViewport(page, col)).inside, `${label}: the whole ${kind} pane is inside the viewport (${(await inViewport(page, col)).box})`);
    else if (kind === "stock") check((await inViewport(page, col.locator(".engine-outcome"))).inside, `${label}: the stock outcome line is inside the viewport without scrolling the panes`);
  }
  const sb = await stock.boundingBox();
  const fb = await fork.boundingBox();
  if (wide) check(sb !== null && fb !== null && fb.x > sb.x && Math.abs(fb.y - sb.y) < 4, `${label}: the two columns sit side by side`);
  else check(sb !== null && fb !== null && fb.y > sb.y && Math.abs(fb.x - sb.x) < 4, `${label}: the two columns are stacked, stock first`);
  if (SCREENS) {
    mkdirSync(SCREENS_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENS_DIR, `first-run-two-engines-${label}.png`) });
  }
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
      watchConsole(page);
      await measure(page, served.origin, `${legacy ? "before" : "after"} ${w}x${h}`);
      await context.close();
    }
    if (!legacy) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 810 } });
      const wp = await context.newPage();
      watchConsole(wp);
      await checkRealWorksheet(wp, served.origin);
      await context.close();
      const narrow = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const np = await narrow.newPage();
      watchConsole(np);
      await np.goto(`${served.origin}/`, { waitUntil: "load" });
      await np.locator("#first-run-start").click();
      await np.locator("#first-run-status").getByText(/embeds read from the archive/).waitFor({ timeout: 5 * 60_000 });
      await checkTwoEngines(np, "390x844", false);
      await narrow.close();
      await checkFallback(browser, served.origin);
      check(policyMessages.length === 0, `no permissions-policy message in the console during the runs${policyMessages.length > 0 ? ` (${policyMessages[0]})` : ""}`);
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
