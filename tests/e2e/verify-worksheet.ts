/**
 * Checks "Recover all" and the worksheet block (Req 56) in a real browser: `npm run verify:worksheet`.
 *
 * 1. The build with no proxy address (VITE_PROXY_URL=none, since core/src/product.ts now holds one): the count is shown, "Recover all" does not exist.
 * 2. A build with VITE_PROXY_URL pointing at `proxy/src/local.ts` (the real handler), whose upstream
 *    `fetch` is replaced by the fixture captures, so nothing reaches the archive. It pastes a Markdown
 *    worksheet with iframes, and checks one request at a time, the pause, the block, the rewritten
 *    document, a failure, and Cancel.
 * Rebuilds the no-proxy build at the end, so dist/ is the manual-only build the other checks use.
 */

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { ROOT, serveDist } from "./serve-dist";
import { startLocalProxy } from "../../proxy/src/local";
import { FIXTURES } from "../fixtures/index";
import { WORKSHEET_PAUSE_MS } from "../../core/src/worksheet";
import { openPaste } from "./open-paste";

const PROXY_PORT = 8799;
const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};
const build = (proxy: string): void => {
  execSync("npx vite build && npx tsx scripts/build-standalone.ts", { cwd: ROOT, stdio: "ignore", env: { ...process.env, VITE_PROXY_URL: proxy } });
};

// Four python fixtures of the sample index whose capture holds a lesson.
const lessons = FIXTURES.filter((f) => f.type === "python" && f.captureKind === "ok" && f.expectedExtraction === "ok").slice(0, 4);
const ids = lessons.map((f) => f.id);
const addr = (i: number): string => lessons[i]!.originalUrl;
const NOT_IN_INDEX = "https://trinket.io/embed/python/ffffffff01";
const worksheet = `# Week 2\n\nStart here:\n\n<iframe src="${addr(0)}" width="100%" height="356"></iframe>\n\nThen [the second](${addr(1)}), the third ${addr(2)} and the fourth ${addr(3)}.\n\nThis one is gone: ${NOT_IN_INDEX}\n`;

async function paste(page: Page, text: string): Promise<void> {
  await openPaste(page);
  await page.locator("#paste-input").fill(text);
  await page.locator("#paste-submit").click();
  await page.locator(".result-row").first().waitFor();
}

async function main(): Promise<void> {
  const browser = await chromium.launch();
  try {
    // 1. No proxy address.
    build("none");
    let served = await serveDist({ indexDir: join(ROOT, "tests", "fixtures", "index") });
    let page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    await page.goto(`${served.origin}/`);
    await paste(page, worksheet);
    check((await page.locator("#worksheet-mount .worksheet-count").innerText()).startsWith("5 distinct embeds found; 4 have a capture to read."), "no proxy: the count is shown (5 embeds, 4 with a capture)");
    check((await page.getByRole("button", { name: "Recover all" }).count()) === 0 || !(await page.getByRole("button", { name: "Recover all" }).isVisible()), "no proxy: there is no Recover all");
    check((await page.locator("#worksheet-mount").innerText()).includes("manual step"), "no proxy: the page points to the manual step of each lesson");
    await served.close();

    // 2. With a proxy: the real handler, a fixture archive behind it.
    build(`http://127.0.0.1:${PROXY_PORT}/`);
    const upstream: { id: string; at: number; inFlight: number }[] = [];
    let inFlight = 0;
    let failId = "";
    const fakeArchive = (async (url: string): Promise<Response> => {
      const id = /\/embed\/\w+\/([0-9a-f]+)/.exec(url)?.[1] ?? "";
      inFlight += 1;
      upstream.push({ id, at: Date.now(), inFlight });
      await new Promise((r) => setTimeout(r, 150));
      inFlight -= 1;
      const fx = lessons.find((f) => f.id === id);
      if (fx === undefined || id === failId) return new Response("busy", { status: 503 });
      return new Response(readFileSync(join(ROOT, "tests", "fixtures", "captures", fx.captureFile), "utf8"), { status: 200 });
    }) as unknown as typeof fetch;
    let proxy = startLocalProxy(PROXY_PORT, {} as NodeJS.ProcessEnv, fakeArchive);
    await new Promise((r) => proxy.once("listening", r));
    served = await serveDist({ indexDir: join(ROOT, "tests", "fixtures", "index") });
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route("https://web.archive.org/**", (r) => r.abort("failed"));
      await context.route("https://archive.org/**", (r) => r.abort("failed"));
      page = await context.newPage();
      await page.goto(`${served.origin}/`);
      await paste(page, worksheet);
      check(await page.getByRole("button", { name: "Recover all" }).isVisible(), "proxy: Recover all is offered");
      // A failure at the archive: that lesson says why, the others are read.
      // (A good answer is cached by the proxy for a day, so the failure goes first.)
      failId = ids[1]!;
      await page.getByRole("button", { name: "Recover all" }).click();
      await page.locator("#worksheet-mount .worksheet-status", { hasText: /read, \d failed/ }).first().waitFor({ timeout: 60_000 });
      const s2 = await page.locator("#worksheet-mount .worksheet-state").allInnerTexts();
      check(s2[1]!.startsWith("failed: ") && s2[0] === "read" && s2[2] === "read", `proxy failure: one lesson failed with a reason, the rest read (${s2[1]})`);
      const b2 = await page.locator("#worksheet-mount .worksheet-box textarea").first().inputValue();
      check(new RegExp(`${addr(1).replace(/[.?]/g, "\\$&")}\\n  no replacement: .*manual step`).test(b2), "proxy failure: the block sends that lesson to its manual step");
      upstream.length = 0;
      failId = "";
      // A fresh proxy, so that its cache is empty and every request below reaches the (fixture) archive.
      await new Promise((r) => proxy.close(r));
      proxy = startLocalProxy(PROXY_PORT, {} as NodeJS.ProcessEnv, fakeArchive);
      await new Promise((r) => proxy.once("listening", r));
      await page.reload();
      await paste(page, worksheet);

      await page.getByRole("button", { name: "Recover all" }).click();
      await page.locator("#worksheet-mount .worksheet-output").waitFor({ state: "visible", timeout: 60_000 });
      const ups = upstream.splice(0);
      check(ups.map((u) => u.id).join() === ids.join(), "proxy: the four recoverable lessons were asked for, in order, and the embed with no capture was not");
      check(ups.every((u) => u.inFlight === 1), "proxy: one request was in flight at a time");
      const gaps = ups.slice(1).map((u, i) => u.at - ups[i]!.at);
      check(gaps.every((g) => g >= WORKSHEET_PAUSE_MS), `proxy: at least ${WORKSHEET_PAUSE_MS} ms between requests (gaps ${gaps.join(", ")} ms)`);
      const states = await page.locator("#worksheet-mount .worksheet-state").allInnerTexts();
      check(states.join() === "read,read,read,read", `proxy: every lesson shows its state (${states.join()})`);
      const boxes = await page.locator("#worksheet-mount .worksheet-box textarea").evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value));
      const [block, doc] = boxes as [string, string];
      check(lessons.every((_f, i) => block.includes(addr(i))) && block.includes(`${NOT_IN_INDEX}\n  no replacement:`), "proxy: the block maps every original address to a replacement or says why not");
      check((block.match(/replacement address: http:\/\/127\.0\.0\.1:\d+\/runner\.html#/g) ?? []).length === 4, "proxy: four replacement addresses point at this site's runner");
      check(!lessons.some((_f, i) => doc.includes(addr(i))) && doc.includes(NOT_IN_INDEX), "proxy: the document has no recovered embed left and keeps the one with no capture");
      check(doc.includes(".\n\nThis one is gone") && doc.startsWith("# Week 2\n\nStart here:\n\n<iframe src=\"http://127.0.0.1:") && doc.includes("This one is gone: "), "proxy: the text around the replaced embeds is as pasted");
      // A replacement address from the block opens and runs.
      const url = /replacement address: (\S+)/.exec(block)![1]!;
      const run = await context.newPage();
      await run.goto(url);
      await run.locator("#run:not([disabled])").waitFor({ timeout: 30_000 });
      check(true, "proxy: the first replacement address opens the runner with its lesson");
      await run.close();
      await page.screenshot({ path: join(ROOT, "docs", "screens", "worksheet-1280x800.png"), fullPage: true });

      // Cancel.
      await page.getByRole("button", { name: "Recover all" }).click();
      await page.getByRole("button", { name: "Cancel" }).waitFor();
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.locator("#worksheet-mount .worksheet-status", { hasText: "Cancelled" }).first().waitFor({ timeout: 30_000 });
      const s3 = await page.locator("#worksheet-mount .worksheet-state").allInnerTexts();
      check(s3.filter((s) => s === "read").length < 4, `cancel: stopped before every lesson was read (${s3.join()})`);
      check(s3.some((s) => s === "cancelled"), "cancel: the lessons not asked for say cancelled");
      await context.close();
    } finally {
      proxy.close();
      await served.close();
    }
  } finally {
    await browser.close();
    build("none"); // dist/ is the manual-only build again (what the other browser checks use)
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
    process.exitCode = 1;
  } else console.log("\nAll worksheet checks passed.");
}

void main();
