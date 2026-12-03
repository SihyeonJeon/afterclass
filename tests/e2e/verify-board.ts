/**
 * Checks the board beside the code (Req 55) and the Sense HAT controls (Req 54.3) in a real browser:
 * `npm run verify:board`. Opens the built runner page with a lesson in its address (the page a
 * Replacement_URL opens) at 1280x800 and 390x844, runs it, and measures where the LED matrix, the
 * Processing canvas and the turtle canvas are.
 *
 *   1280x800: each board is fully inside the first screen (no scrolling) and starts to the right of the code.
 *   390x844:  the layout is one column: each board is above the code (the result first) and inside the width of the screen.
 *
 * Then, on the Sense HAT page: the orientation fields change what the program reads, the joystick
 * buttons are off until a run and send events during one, and an unsupported call ends the run with a
 * message that names it. Writes docs/screens/board-*.png. Every lesson is a fixture.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { ROOT, serveDist } from "./serve-dist";
import { encodeFragment } from "../../core/src/fragment";
import { RUNTIME_FIXTURES } from "../fixtures/runtime/index";
import { SENSE_HAT_FIXTURES, type SenseHatFixture } from "../fixtures/sensehat";

const OUT = join(ROOT, "docs", "screens");
const SIZES = [
  { tag: "1280x800", width: 1280, height: 800 },
  { tag: "390x844", width: 390, height: 844 },
] as const;

const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const TURTLE = ["import turtle", "t = turtle.Turtle()", "for i in range(4):", "    t.forward(80)", "    t.left(90)", "print('square drawn')", ""].join("\n");

function fragmentOf(name: string, code: string): string {
  return encodeFragment({ files: [{ name: "main.py", content: code }], name, language: "python", captureTimestamp: "20240301101010", originalUrl: "https://trinket.io/embed/python/5e45e10000" });
}
const hat = (name: string): SenseHatFixture => SENSE_HAT_FIXTURES.find((f) => f.name === name) as SenseHatFixture;

interface Box { top: number; bottom: number; left: number; right: number; width: number; height: number }
async function box(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  });
}

async function openAndRun(page: Page, origin: string, fragment: string): Promise<void> {
  await page.goto(`${origin}/runner.html#${fragment}`);
  await page.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
  await page.locator("#run").click();
  await page.locator("#run-state", { hasText: /^(Finished|Stopped by an error)$/ }).waitFor({ timeout: 30_000 });
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const served = await serveDist();
  const browser = await chromium.launch();
  const processing = RUNTIME_FIXTURES.find((f) => f.name === "processing-sketch");
  if (processing === undefined) throw new Error("fixture processing-sketch is missing");
  const scenes = [
    { name: "sense-hat", code: hat("orientation").code, board: "#sense-hat-matrix" },
    { name: "turtle", code: TURTLE, board: "#turtle canvas, #turtle svg, #turtle" },
    { name: "processing", code: processing.lesson.files[0]!.content, board: "#processing canvas, #processing" },
  ];
  try {
    for (const size of SIZES) {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
      await context.route("https://web.archive.org/**", (r) => r.abort("failed"));
      for (const scene of scenes) {
        const page = await context.newPage();
        await openAndRun(page, served.origin, fragmentOf(`Board check: ${scene.name}`, scene.code));
        await page.waitForTimeout(300);
        const tag = `${scene.name} at ${size.tag}`;
        const code = await box(page, "#editor-host");
        const board = await box(page, scene.board);
        const scrollY = await page.evaluate<number>("window.scrollY");
        const pageWidth = await page.evaluate<number>("document.documentElement.scrollWidth");
        check(board.height > 20 && board.width > 20, `${tag}: the board is drawn (${Math.round(board.width)}x${Math.round(board.height)})`);
        check(pageWidth <= size.width, `${tag}: the page does not scroll sideways`);
        if (size.width >= 1000) {
          check(scrollY === 0, `${tag}: the page has not scrolled`);
          check(board.top >= 0 && board.bottom <= size.height, `${tag}: the board is inside the first screen (top ${Math.round(board.top)}, bottom ${Math.round(board.bottom)} of ${size.height})`);
          check(board.left >= code.right - 1, `${tag}: the board is beside the code (board left ${Math.round(board.left)}, code right ${Math.round(code.right)})`);
        } else {
          check(board.bottom <= code.top + 1, `${tag}: the board is above the code (one column, the result first)`);
          check(board.right <= size.width + 1 && board.left >= -1, `${tag}: the board fits the width`);
        }
        // The order of the page for a keyboard: code, run controls, output, then the board.
        const order = await page.evaluate(`(() => {
          const pos = (s) => { const e = document.querySelector(s); return e ? e.compareDocumentPosition(document.querySelector('${scene.board.split(",")[0]}')) : 0; };
          return [pos('#editor-host'), pos('#run'), pos('#output')];
        })()`) as number[];
        check(order.every((o) => (o & 4) !== 0), `${tag}: in the page order the board follows the code, Run and the output`);
        if (scene.name === "sense-hat") await page.screenshot({ path: join(OUT, `sense-hat-${size.tag}.png`), fullPage: true });
        else await page.screenshot({ path: join(OUT, `board-${scene.name}-${size.tag}.png`), fullPage: size.width < 1000 });
        await page.close();
      }

      if (size.width >= 1000) {
        // Orientation controls change what the program reads.
        let page = await context.newPage();
        await page.goto(`${served.origin}/runner.html#${fragmentOf("Compass", hat("compass").code)}`);
        await page.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
        await page.locator("#imu-yaw").fill("90");
        await page.locator("#run").click();
        await page.locator("#run-state", { hasText: /^Finished$/ }).waitFor({ timeout: 30_000 });
        const text = await page.locator("#output").innerText();
        check(text.includes("north is at 90.0 degrees"), "the yaw field sets the compass reading the program gets");
        check((await page.locator("#sense-hat-readings").innerText()).includes("emulated values"), "every reading shown is labelled as emulated");
        await page.close();

        // The joystick: off before a run, sends events during one.
        page = await context.newPage();
        await page.goto(`${served.origin}/runner.html#${fragmentOf("Joystick", hat("joystick").code)}`);
        await page.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
        check(await page.locator('button[data-stick="up"]').isDisabled(), "the joystick buttons are off before a run");
        await page.locator("#run").click();
        await page.locator("#run-state", { hasText: /^Running/ }).waitFor({ timeout: 10_000 });
        check(await page.locator('button[data-stick="right"]').isEnabled(), "the joystick buttons are on while the program runs");
        await page.locator('button[data-stick="right"]').click();
        await page.locator('button[data-stick="down"]').click();
        await page.locator('button[data-stick="middle"]').click();
        await page.locator("#run-state", { hasText: /^Finished$/ }).waitFor({ timeout: 15_000 });
        const out = await page.locator("#output").innerText();
        check(/right -> 4 3\s+down -> 4 4\s+middle -> 3 3/.test(out), "joystick pushes reach the program as events, in order");
        check(await page.locator('button[data-stick="right"]').isDisabled(), "the joystick buttons are off again after the run");
        await page.screenshot({ path: join(OUT, `sense-hat-joystick-${size.tag}.png`), fullPage: false });
        await page.close();

        // An unsupported call ends the run with a message that names it, and the page lists it.
        page = await context.newPage();
        await openAndRun(page, served.origin, fragmentOf("Unsupported", hat("unsupported-call").code));
        const msg = await page.locator("#output").innerText();
        check(/AttributeError/.test(msg) && msg.includes("load_image"), "an unsupported call ends the run with an AttributeError that names it");
        check((await page.locator("#sense-hat-unsupported").innerText()).includes("load_image()"), "the page lists the unsupported call");
        await page.close();
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await served.close();
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
    process.exitCode = 1;
  } else console.log("\nAll board checks passed.");
}

void main();
