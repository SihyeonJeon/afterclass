/**
 * Checks the deployed proxy from a real browser: `npm run verify:deployed` (Req 58.7).
 *
 * Builds the app with the address in core/src/product.ts, serves dist/ with the shipped index, draws
 * 14 `python` entries from that index with a fixed seed, pastes their addresses, presses "Recover all"
 * and reports: how many were read, how many failed, the time taken, and every request the page made
 * outside its own origin with its status. Then it sends the Worker an address outside the archive and
 * an archived-image address directly and reports the statuses.
 *
 * It uses the live Worker and the live archive, so the numbers vary with the archive's load. It prints
 * counts and statuses only and keeps no lesson text. It does not run the lessons in the Runner.
 * Leaves dist/ as the build of core/src/product.ts, which is the published build; the other browser checks build with `npm run build:manual`.
 */

import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { ROOT, serveDist } from "./serve-dist";
import { PROXY_URL } from "../../core/src/product";
import { decodeShard } from "../../core/src/index-lookup";
import type { IndexEntry } from "../../core/src/types";
import { openPaste } from "./open-paste";

const COUNT = 14;
const SEED = 20260903;
const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

/** mulberry32: a small seeded generator, so that the same 14 entries are drawn every time. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawSample(): IndexEntry[] {
  const dir = join(ROOT, "app", "public", "index");
  const all: IndexEntry[] = [];
  for (const f of readdirSync(dir).filter((n) => /^[0-9a-f]{2}\.json$/.test(n)).sort()) {
    all.push(...(decodeShard(JSON.parse(readFileSync(join(dir, f), "utf8"))) ?? []).filter((e) => e.type === "python"));
  }
  const next = rng(SEED);
  const pool = [...all];
  const out: IndexEntry[] = [];
  while (out.length < COUNT && pool.length > 0) out.push(pool.splice(Math.floor(next() * pool.length), 1)[0]!);
  return out;
}

async function main(): Promise<void> {
  if (PROXY_URL === undefined) throw new Error("PROXY_URL in core/src/product.ts is not set, so there is no deployed proxy to check.");
  const proxy = PROXY_URL;
  execSync("npm run build", { cwd: ROOT, stdio: "ignore", env: { ...process.env, VITE_PROXY_URL: "" } });
  const sample = drawSample();
  console.log(`Sample: ${sample.length} python entries drawn from the shipped index with seed ${SEED}.`);

  const served = await serveDist();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const outside: { origin: string; status: number; cache: string }[] = [];
    page.on("response", (res) => {
      const u = new URL(res.url());
      if (u.origin !== served.origin) outside.push({ origin: u.origin, status: res.status(), cache: res.headers()["x-proxy-cache"] ?? "" });
    });
    await page.goto(`${served.origin}/`);
    await openPaste(page);
    await page.locator("#paste-input").fill(sample.map((e) => e.originalUrl).join("\n"));
    await page.locator("#paste-submit").click();
    await page.locator(".result-row").first().waitFor();
    const started = Date.now();
    await page.getByRole("button", { name: "Recover all" }).click();
    await page.locator("#worksheet-mount .worksheet-output").waitFor({ state: "visible", timeout: 5 * 60_000 });
    const seconds = Math.round((Date.now() - started) / 1000);
    const summary = (await page.locator("#worksheet-mount .worksheet-status").first().innerText()).trim();
    const read = Number(/(\d+) read/.exec(summary)?.[1] ?? "0");
    const failed = Number(/(\d+) failed/.exec(summary)?.[1] ?? "-1");
    console.log(`Recover all: ${summary} Elapsed ${seconds} s.`);

    const byKey = new Map<string, number>();
    for (const o of outside) byKey.set(`${o.origin} -> ${o.status}${o.cache !== "" ? ` (proxy cache ${o.cache})` : ""}`, (byKey.get(`${o.origin} -> ${o.status}${o.cache !== "" ? ` (proxy cache ${o.cache})` : ""}`) ?? 0) + 1);
    console.log("Requests outside the page's origin:");
    for (const [k, n] of byKey) console.log(`  ${n} x ${k}`);

    check(read + failed === sample.length, `every embed reached an end state (${read} read, ${failed} failed of ${sample.length})`);
    check(outside.length > 0 && outside.every((o) => o.origin === new URL(proxy).origin), "the only origin outside the page's own was the Worker");
    check(outside.filter((o) => o.status === 200).length === read, `the Worker answered 200 as often as lessons were read (${read})`);
    console.log(`Reported, not asserted: ${read} of ${sample.length} read, ${failed} failed, ${seconds} s.`);

    // Direct requests.
    const ask = async (url: string): Promise<{ status: number; allow: string | null }> => {
      const r = await fetch(`${proxy}/?url=${encodeURIComponent(url)}`);
      await r.arrayBuffer();
      return { status: r.status, allow: r.headers.get("access-control-allow-origin") };
    };
    const off = await ask("https://example.org/");
    check(off.status === 403, `an address outside the archive answered ${off.status} (expected 403)`);
    const image = await ask("https://web.archive.org/web/20250211183314im_/https://trinket.io/embed/python/003d561957");
    check(image.status === 403, `an archived-image address answered ${image.status} (expected 403)`);
    console.log(`Access-Control-Allow-Origin on a Worker answer: ${off.allow ?? "(none)"}`);
    await context.close();
  } finally {
    await browser.close();
    await served.close();
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
    process.exitCode = 1;
  } else console.log("\nAll deployed-proxy checks passed.");
}

void main();
