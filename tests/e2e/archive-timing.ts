/**
 * Probe for the archived image limits (Req 37). Run by hand: `npx tsx tests/e2e/archive-timing.ts`.
 *
 * Loads long-archived public images (W3C icons, not lesson assets) through
 * `https://web.archive.org/web/2im_/<address>` from a project-made page, the way the Runner loads
 * them, and prints how long each load took at parallelism 1, 3 and 6. A second mode applies a
 * fixed per-attempt limit (the old 8 s) and abandons the request the way the Runner did, to see
 * whether the browser reports the request as aborted.
 *
 * This is the only script that sends real requests to the archive from a browser. It uses
 * at most 6 requests at a time and no retries.
 */

import { createServer } from "node:http";
import { chromium } from "@playwright/test";

/** Public images the archive captured long before the shutdown. Not lesson assets. */
const POOL = [
  "https://www.apache.org/img/asf_logo.png", "https://www.w3.org/Icons/valid-xhtml10.png", "https://www.w3.org/Icons/valid-mathml20.png",
  "https://www.w3.org/Icons/valid-svg11-blue.png", "https://www.debian.org/Pics/openlogo-50.png", "https://www.w3.org/Icons/valid-svg11.png",
  "https://www.w3.org/2008/site/images/logo-w3c-mobile-lg.png", "https://www.w3.org/Icons/valid-html401.png", "https://www.w3.org/Icons/valid-xhtml10-blue.png",
  "https://www.w3.org/Icons/valid-html40.png", "https://www.w3.org/Icons/w3c_home.png", "https://www.w3.org/Icons/w3c_main.png",
  "https://www.python.org/static/img/python-logo.png", "https://www.w3.org/Icons/valid-xhtml11.png", "https://www.gnu.org/graphics/heckert_gnu.small.png",
  "https://www.gimp.org/images/frontpage/wilber-big.png", "https://www.w3.org/Icons/valid-mathml20-blue.png", "https://www.ruby-lang.org/images/header-ruby-logo.png",
  "https://www.w3.org/Icons/valid-css-blue.png", "https://www.w3.org/Icons/valid-html401-blue.png", "https://www.w3.org/Icons/valid-css.png",
  "https://www.w3.org/Icons/WWW/w3c_home_nb.png", "https://www.kernel.org/theme/images/logos/tux.png",
  "https://www.mozilla.org/media/img/logos/firefox/logo-quantum.9c5e96634f92.png", "https://www.postgresql.org/media/img/about/press/elephant.png",
  "https://www.w3.org/Icons/valid-xhtml11-blue.png", "https://www.w3.org/Icons/w3c_home.gif",
];

const PAGE = `<!doctype html><meta charset="utf-8"><title>archive probe</title>
<script>
  // loadOne(url, limitMs): resolves {ok, ms}; limitMs 0 means wait without a limit (up to 120 s).
  window.loadOne = (url, limitMs) => new Promise((resolve) => {
    const t0 = performance.now();
    const img = new Image();
    let done = false;
    const end = (ok, why) => { if (done) return; done = true; clearTimeout(timer); resolve({ url, ok, why, ms: Math.round(performance.now() - t0) }); };
    const timer = setTimeout(() => { img.onload = img.onerror = null; img.src = ""; end(false, "abandoned"); }, limitMs || 120000);
    img.onload = () => end(true, "load");
    img.onerror = () => end(false, "error");
    img.src = url;
  });
  // runLevel(urls, parallelism, limitMs): loads urls with a pool of the given width.
  window.runLevel = async (urls, width, limitMs) => {
    const out = []; let next = 0;
    const worker = async () => { while (next < urls.length) { const u = urls[next++]; out.push(await window.loadOne(u, limitMs)); } };
    const t0 = performance.now();
    await Promise.all(Array.from({ length: width }, worker));
    return { width, wall: Math.round(performance.now() - t0), out };
  };
</script>`;

const stats = (xs: number[]): string => {
  if (xs.length === 0) return "n/a";
  const s = [...xs].sort((a, b) => a - b);
  const med = s[Math.floor(s.length / 2)]!;
  return `min ${s[0]} median ${med} max ${s[s.length - 1]} ms (n=${xs.length})`;
};

async function main(): Promise<void> {
  const server = createServer((_, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(PAGE);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const net: { url: string; failure: string | null }[] = [];
  page.on("requestfailed", (r) => {
    if (r.url().startsWith("https://web.archive.org/")) net.push({ url: r.url(), failure: r.failure()?.errorText ?? "?" });
  });
  await page.goto(`http://127.0.0.1:${port}/`);

  const urlsFor = (from: number, n: number): string[] => POOL.slice(from, from + n).map((u) => `https://web.archive.org/web/2im_/${u}`);

  const plan: { width: number; limit: number; from: number; n: number; label: string }[] = [
    { width: 1, limit: 0, from: 0, n: 6, label: "parallelism 1, no limit" },
    { width: 3, limit: 0, from: 6, n: 6, label: "parallelism 3, no limit" },
    { width: 6, limit: 0, from: 12, n: 6, label: "parallelism 6, no limit" },
    { width: 6, limit: 0, from: 18, n: 4, label: "parallelism 6, no limit (second round)" },
    { width: 3, limit: 0, from: 22, n: 3, label: "parallelism 3, no limit (second round)" },
    { width: 1, limit: 0, from: 25, n: 2, label: "parallelism 1, no limit (second round)" },
  ];
  if (process.argv.includes("--platform")) plan.length = 0;
  if (process.argv.includes("--old-limit")) {
    plan.length = 0;
    plan.push({ width: 3, limit: 8000, from: 0, n: 6, label: "parallelism 3, each load abandoned after 8 s (the old rule); images already requested above" });
    plan.push({ width: 6, limit: 8000, from: 6, n: 6, label: "parallelism 6, each load abandoned after 8 s (the old rule); images already requested above" });
  }

  for (const p of plan) {
    const before = net.length;
    const r = (await page.evaluate(([u, w, l]) => (window as any).runLevel(u, w, l), [urlsFor(p.from, p.n), p.width, p.limit] as const)) as {
      wall: number;
      out: { url: string; ok: boolean; why: string; ms: number }[];
    };
    await page.waitForTimeout(1000);
    const good = r.out.filter((o) => o.ok).map((o) => o.ms);
    const bad = r.out.filter((o) => !o.ok);
    console.log(`\n${p.label}: wall ${r.wall} ms; loaded ${good.length}/${r.out.length}; per-image ${stats(good)}`);
    for (const b of bad) console.log(`  not loaded: ${b.why} after ${b.ms} ms ${b.url}`);
    for (const f of net.slice(before)) console.log(`  browser reported: ${f.failure} ${f.url}`);
  }
  // What the page can learn about a request in progress (decides whether an inactivity limit is possible).
  const seen = await page.evaluate(async (u) => {
    await (window as any).loadOne(u, 0);
    const one = performance.getEntriesByType("resource").filter((e) => e.name.startsWith("https://web.archive.org/")).slice(-1)[0] as PerformanceResourceTiming | undefined;
    let cors = "";
    try {
      const r = await fetch(u, { mode: "cors" });
      cors = `fetch(cors) answered ${r.status}`;
    } catch (e) {
      cors = `fetch(cors) rejected: ${(e as Error).message}`;
    }
    return { responseStart: one?.responseStart, transferSize: one?.transferSize, cors };
  }, urlsFor(0, 1)[0]!);
  console.log(`\nWhat the page can see: Resource Timing responseStart=${seen.responseStart}, transferSize=${seen.transferSize} (0 means hidden for a cross-origin image); ${seen.cors}`);
  await browser.close();
  server.close();
}

void main();
