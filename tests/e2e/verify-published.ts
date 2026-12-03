/**
 * Opens the published site (`LIVE_URL` in core/src/product.ts) in headless Chromium: `npm run verify:published`.
 *
 * Confirms that the page loads, that its note about the live check names the proxy of `PROXY_URL` (so the
 * published build has the proxy configured), and that a first load asks nothing outside the site's origin
 * and logs no console error. It pastes nothing and recovers nothing, prints counts and statuses only, and
 * keeps no lesson text. Needs the network.
 */

import { chromium } from "@playwright/test";
import { LIVE_URL, PROXY_URL } from "../../core/src/product";

const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

async function main(): Promise<void> {
  if (LIVE_URL === undefined || PROXY_URL === undefined) throw new Error("LIVE_URL and PROXY_URL in core/src/product.ts must both be set.");
  const origin = new URL(LIVE_URL).origin;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const outside: string[] = [];
    const errors: string[] = [];
    page.on("response", (r) => {
      if (new URL(r.url()).origin !== origin) outside.push(`${new URL(r.url()).origin} ${r.status()}`);
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(String(e)));
    const response = await page.goto(LIVE_URL, { waitUntil: "networkidle" });
    check(response?.status() === 200, `${LIVE_URL} answers 200 (${response?.status()})`);
    check((await page.title()).startsWith("Afterclass"), "the page title starts with the product name");
    check((await page.locator("textarea").count()) >= 1, "the paste box is present");
    // The note about the proxy sits beside the paste box, which opens from "Paste your own embeds" on a page with the one-press first screen.
    if (await page.locator("#own-embeds-toggle").count()) await page.locator("#own-embeds-toggle").click();
    const text = await page.locator("body").innerText();
    check(text.includes(PROXY_URL), `the page names the proxy ${PROXY_URL} (so the build has it configured)`);
    check(!text.includes("127.0.0.1"), "the page names no local address");
    check(outside.length === 0, `requests outside ${origin} on first load: ${outside.length}${outside.length > 0 ? ` (${outside.join(", ")})` : ""}`);
    check(errors.length === 0, `console errors: ${errors.length}`);
  } finally {
    await browser.close();
  }
  if (failures.length > 0) {
    console.log(`\n${failures.length} check(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll checks passed.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
