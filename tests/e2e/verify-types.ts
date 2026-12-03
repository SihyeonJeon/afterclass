/**
 * Browser checks for lessons of type `html` and for the types that are read and offered as files only
 * (Requirements 49 to 51). Run after `npm run build`: `npm run verify:types`.
 *
 * What is counted as "a request that left the app's origin": every request of the page and of all its
 * frames that the browser would send to the network after its own policy checks. The context routes
 * every request; a request to the app's origin goes on, any other is recorded (and answered, so the
 * page goes on). A request that a policy blocks is never sent, so it is not recorded. A second server
 * on another port records what reaches it. The lessons are the fixtures written for this project.
 *
 * Standalone script, like verify-app.ts: it is not a Playwright test file and vitest does not pick it up.
 */

import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wrapLessonInCapturePage } from "../../core/src/extract";
import { chromium, type Browser, type BrowserContext, type FrameLocator, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { encodeFragment, type FragmentPayload } from "../../core/src/fragment";
import { FILES_ONLY_FIXTURES, HTML_FIXTURES, DECOY_TOKEN, BLOG_HOST, VIDEO_HOST, typeFixture, type TypeFixture } from "../fixtures/types";
import { assembleHtml, htmlFramePolicy } from "../../core/src/html-lesson";
import { ROOT, serveDist, type DistServer } from "./serve-dist";
import { openPaste } from "./open-paste";

interface Result {
  group: string;
  name: string;
  ok: boolean;
  detail: string;
}
const results: Result[] = [];
let currentGroup = "";
const group = (name: string): void => {
  currentGroup = name;
  console.log(`\n== ${name}`);
};
function check(name: string, ok: boolean, detail = ""): boolean {
  results.push({ group: currentGroup, name, ok, detail });
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${name}${!ok && detail !== "" ? `\n        ${detail}` : ""}`);
  return ok;
}
async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    check(name, false, e instanceof Error ? (e.message.split("\n")[0] ?? String(e)) : String(e));
    return undefined;
  }
}

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const CAPTURES = join(ROOT, "tests", "fixtures", "captures");
const TIMEOUT = 20_000;

/* ---------- the second server ---------- */

interface Decoy {
  origin: string;
  hits: string[];
  close(): Promise<void>;
}

async function startDecoy(): Promise<Decoy> {
  const hits: string[] = [];
  const server: Server = createServer((req, res) => {
    if ((req.url ?? "").startsWith("/control.html")) {
      // A page with no policy that holds the lesson frame: the control of the self-navigation check.
      const q = new URL(req.url ?? "", "http://x").searchParams;
      res.setHeader("Content-Type", "text/html");
      res.end(
        `<!doctype html><iframe id=f sandbox="allow-scripts"></iframe><script>` +
          `var f=document.getElementById("f");f.src=${JSON.stringify(q.get("src"))};` +
          `addEventListener("message",function(e){var d=e.data;if(e.source===f.contentWindow&&d&&d.state==="ready"){` +
          `f.contentWindow.postMessage({protocol:"afterclass-lesson-frame",version:1,type:"show",csp:${JSON.stringify(q.get("csp"))},html:${JSON.stringify(q.get("html"))}},"*")}});` +
          `<\/script>`,
      );
      return;
    }
    hits.push(req.url ?? "");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "image/gif");
    res.end(GIF);
  });
  const origin = await new Promise<string>((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      if (a === null || typeof a === "string") return fail(new Error("no address"));
      ok(`http://127.0.0.1:${a.port}`);
    });
  });
  return { origin, hits, close: () => new Promise((ok) => server.close(() => ok())) };
}

/* ---------- a lesson page with a request log ---------- */

interface Session {
  context: BrowserContext;
  page: Page;
  /** Requests to an origin other than the app's that were sent (not blocked by a policy). */
  leaked: string[];
  frame: FrameLocator;
}

async function newSession(browser: Browser, appOrigin: string, decoy: Decoy): Promise<Session> {
  const context = await browser.newContext({ acceptDownloads: true });
  const leaked: string[] = [];
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith("data:") || url.startsWith("about:") || url.startsWith("file:") || new URL(url).origin === appOrigin) return route.continue();
    leaked.push(url);
    if (url.startsWith(decoy.origin)) return route.continue();
    return route.fulfill({ status: 200, contentType: "image/gif", body: GIF, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  const page = await context.newPage();
  return { context, page, leaked, frame: page.frameLocator('iframe[title="Archived web page"]') };
}

/** The fixture's lesson as a fragment. The decoy token is replaced by the second server's origin. */
function fragmentOf(fx: TypeFixture, decoyOrigin: string): string {
  const payload: FragmentPayload = {
    files: fx.lesson.files.map((f) => ({ name: f.name, content: f.content.split(DECOY_TOKEN).join(decoyOrigin) })),
    name: fx.lesson.name,
    language: fx.lesson.language,
    captureTimestamp: fx.timestamp,
    originalUrl: fx.originalUrl,
  };
  if (fx.lesson.assetNames.length > 0) payload.assetNames = fx.lesson.assetNames;
  const refs = fx.lesson.assetReferences.filter((r) => r.url !== "");
  if (refs.length > 0) payload.assetReferences = refs;
  return encodeFragment(payload);
}

async function openHtml(s: Session, origin: string, fx: TypeFixture, decoyOrigin: string): Promise<void> {
  await s.page.goto(`${origin}/html-runner.html#${fragmentOf(fx, decoyOrigin)}`);
  await s.page.locator("#run-state").filter({ hasText: /^(Showing|Nothing to show|Not shown)/ }).waitFor({ state: "attached", timeout: TIMEOUT });
}

const settle = (page: Page): Promise<void> => page.waitForTimeout(700);

/* ---------- the checks ---------- */

async function htmlShapesOff(browser: Browser, origin: string, decoy: Decoy): Promise<void> {
  group("html lessons, every opt-in off: what each shape shows, and no request leaves the app's origin");
  for (const fx of HTML_FIXTURES) {
    if (fx.name === "html-navigate") continue;
    await step(fx.name, async () => {
      decoy.hits.length = 0;
      const s = await newSession(browser, origin, decoy);
      await openHtml(s, origin, fx, decoy.origin);
      await settle(s.page);
      const state = (await s.page.locator("#run-state").textContent()) ?? "";
      const fidelity = (await s.page.locator("#fidelity-note").textContent()) ?? "";
      switch (fx.name) {
        case "html-plain":
          check(`${fx.name}: the page is shown`, ((await s.frame.locator("body").textContent()) ?? "").includes("Hello from a plain page"), state);
          check(`${fx.name}: class runs here`, fidelity.startsWith("Fidelity class: runs here"), fidelity.slice(0, 80));
          break;
        case "html-style": {
          const color = await s.frame.locator("h1").evaluate((e) => getComputedStyle(e).color);
          check(`${fx.name}: the style sheet applies`, color === "rgb(200, 0, 0)", color);
          const bg = await s.frame.locator("h1").evaluate((e) => getComputedStyle(e).backgroundImage);
          check(`${fx.name}: url() in the style sheet is the lesson's own file`, bg.startsWith('url("data:image/svg+xml'), bg.slice(0, 60));
          break;
        }
        case "html-script":
          check(`${fx.name}: the script ran`, ((await s.frame.locator("#out").textContent()) ?? "") === "2 + 3 = 5");
          break;
        case "html-library":
          check(`${fx.name}: the 12 kB library and the script after it ran`, ((await s.frame.locator("#out").textContent()) ?? "") === "fn7(3) = 34");
          break;
        case "html-empty-extra":
          check(`${fx.name}: the page is shown with the empty file`, ((await s.frame.locator("body").textContent()) ?? "").includes("empty style sheet"));
          check(`${fx.name}: class runs here`, fidelity.startsWith("Fidelity class: runs here"), fidelity.slice(0, 80));
          break;
        case "html-images-3":
        case "html-images-11": {
          const n = fx.lesson.assetNames.length;
          const srcs = await s.frame.locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
          check(`${fx.name}: ${n} images, each the empty image while archived images are off`, srcs.length === n && srcs.every((x) => x.startsWith("data:image/gif")), `${srcs.length}`);
          check(`${fx.name}: the page lists ${n} images and archived images are off`, (await s.page.locator("#assets-list li").count()) === n && ((await s.page.locator("#assets-mode-state").textContent()) ?? "").length > 0);
          check(`${fx.name}: class runs with notes and names the images`, fidelity.startsWith("Fidelity class: runs with notes") && ((await s.page.locator("#notes-list").textContent()) ?? "").includes(`${n} assets`));
          break;
        }
        case "html-external": {
          const hosts = (await s.page.locator("#hosts-list li").allTextContents()).join(" | ");
          check(`${fx.name}: both hosts are listed, each with its own control, off`, hosts.includes(BLOG_HOST) && hosts.includes(VIDEO_HOST) && (await s.page.locator("#hosts-list input:checked").count()) === 0, hosts);
          check(`${fx.name}: the link out is inert`, (await s.frame.locator("a[data-afterclass-link]").count()) === 1 && (await s.frame.locator('a[href^="https://news"]').count()) === 0);
          await s.frame.locator("a[data-afterclass-link]").click();
          await s.page.locator("#frame-note").filter({ hasText: "wasn't followed" }).waitFor({ timeout: TIMEOUT });
          check(`${fx.name}: clicking it says the link was not followed`, true);
          break;
        }
        case "html-pages": {
          const opts = await s.page.locator("#page-select option").allTextContents();
          check(`${fx.name}: the page chooser lists the three pages`, opts.join(",") === "index.html,about.html,contact.html", opts.join(","));
          await s.frame.getByRole("link", { name: "About" }).click();
          await s.frame.locator("h1", { hasText: "About" }).waitFor({ timeout: TIMEOUT });
          check(`${fx.name}: a link between pages shows that page`, (await s.page.locator("#page-select").inputValue()) === "about.html");
          await s.frame.getByRole("link", { name: "Home" }).click();
          await s.frame.locator("h1", { hasText: "Home" }).waitFor({ timeout: TIMEOUT });
          check(`${fx.name}: and back`, (await s.page.locator("#page-select").inputValue()) === "index.html");
          break;
        }
        case "html-network": {
          check(`${fx.name}: the script ran`, ((await s.frame.locator("#state").textContent()) ?? "").includes("The script ran."));
          const hostRows = (await s.page.locator("#hosts-list li").allTextContents()).join(" | ");
          check(`${fx.name}: the page lists the second server as a host it mentions`, hostRows.includes(decoy.origin.replace("http://", "")), hostRows);
          break;
        }
        case "html-no-page":
          check(`${fx.name}: class can't run here, no Refresh, no frame`, fidelity.includes("can't run here") && !(await s.page.locator("#refresh").isVisible()) && (await s.page.locator("iframe").count()) === 0, fidelity.slice(0, 100));
          break;
      }
      check(`${fx.name}: no request left the app's origin`, s.leaked.length === 0, s.leaked.join(", "));
      check(`${fx.name}: the second server received nothing`, decoy.hits.length === 0, decoy.hits.join(", "));
      await s.context.close();
    });
  }
}

async function optIns(browser: Browser, origin: string, decoy: Decoy): Promise<void> {
  group("html lessons: one host on, archived images on");
  await step("one host", async () => {
    const fx = typeFixture("html-external");
    const s = await newSession(browser, origin, decoy);
    await openHtml(s, origin, fx, decoy.origin);
    await settle(s.page);
    check("external: nothing was requested before a control was used", s.leaked.length === 0, s.leaked.join(", "));
    await s.page.getByLabel(new RegExp(`Allow requests to ${BLOG_HOST.replace(/\./g, "\\.")}`)).check();
    await s.page.locator("#run-state").filter({ hasText: /^Showing/ }).waitFor({ timeout: TIMEOUT });
    await settle(s.page);
    check("external: the allowed host was requested", s.leaked.some((u) => u.startsWith(`https://${BLOG_HOST}/`)), s.leaked.join(", "));
    check("external: the other host was not requested", !s.leaked.some((u) => u.includes(VIDEO_HOST)) && s.leaked.every((u) => u.includes(BLOG_HOST)), s.leaked.join(", "));
    check("external: the page says what it may request", ((await s.page.locator("#network-state").textContent()) ?? "").includes(BLOG_HOST));
    const before = s.leaked.length;
    await s.page.getByLabel(new RegExp(`Allow requests to ${BLOG_HOST.replace(/\./g, "\\.")}`)).uncheck();
    await s.page.locator("#run-state").filter({ hasText: /^Showing/ }).waitFor({ timeout: TIMEOUT });
    await settle(s.page);
    check("external: turned off again, the page asks for nothing more", s.leaked.length === before && ((await s.page.locator("#network-state").textContent()) ?? "").startsWith("Nothing is requested"), `${s.leaked.length} vs ${before}`);
    await s.context.close();
  });

  await step("the second server on", async () => {
    decoy.hits.length = 0;
    const fx = typeFixture("html-network");
    const s = await newSession(browser, origin, decoy);
    await openHtml(s, origin, fx, decoy.origin);
    await settle(s.page);
    check("network: with nothing allowed the second server received nothing", decoy.hits.length === 0 && s.leaked.length === 0, `${decoy.hits.join(",")} ${s.leaked.join(",")}`);
    await s.page.getByLabel(new RegExp(`Allow requests to 127\\.0\\.0\\.1`)).check();
    await s.page.locator("#run-state").filter({ hasText: /^Showing/ }).waitFor({ timeout: TIMEOUT });
    await settle(s.page);
    const paths = [...new Set(decoy.hits.map((h) => h.split("?")[0]))].sort();
    check("network: with the host allowed the page's attempts reach it (so the check above is a real test)", paths.length >= 8, paths.join(" "));
    await s.context.close();
  });

  await step("archived images", async () => {
    const fx = typeFixture("html-images-3");
    const s = await newSession(browser, origin, decoy);
    await openHtml(s, origin, fx, decoy.origin);
    await settle(s.page);
    check("images: no request to the archive before the control is used", s.leaked.length === 0, s.leaked.join(", "));
    await s.page.locator("#assets-mode-toggle").click();
    await s.page.locator("#run-state").filter({ hasText: /^Showing/ }).waitFor({ timeout: TIMEOUT });
    await settle(s.page);
    const images = await s.frame.locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
    check("images: each image shows an address of the archive", images.length === 3 && images.every((x) => x.startsWith("https://web.archive.org/web/") && x.includes("im_/https://trinket.io/proxy/")), images.join(" "));
    check("images: only the archive's image addresses were requested", s.leaked.length > 0 && s.leaked.every((u) => u.startsWith("https://web.archive.org/web/") && u.includes("im_/")), s.leaked.join(", "));
    await s.page.locator("#assets-mode-toggle").click();
    await s.page.locator("#run-state").filter({ hasText: /^Showing/ }).waitFor({ timeout: TIMEOUT });
    const off = await s.frame.locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
    check("images: turned off again, the page shows the empty image", off.every((x) => x.startsWith("data:image/gif")), off.join(" "));
    await s.context.close();
  });
}

async function refreshAndRefusal(browser: Browser, origin: string, decoy: Decoy): Promise<void> {
  group("html lessons: Refresh reads the files, and the frame refuses when the policy does not apply");
  await step("refresh", async () => {
    const s = await newSession(browser, origin, decoy);
    await openHtml(s, origin, typeFixture("html-plain"), decoy.origin);
    const area = s.page.locator(".editor textarea").first();
    const text = await area.inputValue();
    await area.fill(text.replace("Hello from a plain page", "Edited and refreshed"));
    check("refresh: the page still shows the old text before Refresh", ((await s.frame.locator("body").textContent()) ?? "").includes("Hello from a plain page"));
    await s.page.locator("#refresh").click();
    await s.frame.locator("h1", { hasText: "Edited and refreshed" }).waitFor({ timeout: TIMEOUT });
    check("refresh: Refresh reads the edited text and shows it", true);
    check("refresh: there is no Run or Stop control", (await s.page.locator("#run, #stop").count()) === 0);
    await s.context.close();
  });

  await step("refusal", async () => {
    const s = await newSession(browser, origin, decoy);
    await s.page.goto(`${origin}/`);
    const outcome = async (policy: string): Promise<{ status: string; text: string }> =>
      s.page.evaluate(
        async ({ policy, html }) => {
          const f = document.createElement("iframe");
          f.setAttribute("sandbox", "allow-scripts");
          f.setAttribute("src", "lesson-frame.html");
          document.body.append(f);
          const status = await new Promise<string>((resolve) => {
            const t = setTimeout(() => resolve("timeout"), 8000);
            addEventListener("message", (e) => {
              if (e.source !== f.contentWindow) return;
              const d = e.data as { type?: string; state?: string };
              if (d.type !== "frame-status") return;
              if (d.state === "ready") f.contentWindow!.postMessage({ protocol: "afterclass-lesson-frame", version: 1, type: "show", csp: policy, html }, "*");
              else {
                clearTimeout(t);
                resolve(d.state ?? "");
              }
            });
          });
          return { status, text: "" };
        },
        { policy, html: "<!doctype html><p id=x>LESSON TEXT</p>" },
      );
    // A policy that does not block the probe address: the browser would not report a violation.
    const refused = await outcome("default-src *; script-src * 'unsafe-inline'; img-src *");
    check("refusal: a policy that does not block the probe makes the frame refuse", refused.status === "refused", refused.status);
    const frames = s.page.frames().filter((f) => f !== s.page.mainFrame());
    const body = frames.length > 0 ? ((await frames[0]!.locator("body").textContent().catch(() => "")) ?? "") : "";
    check("refusal: and nothing of the lesson was written", !body.includes("LESSON TEXT"), body.slice(0, 60));
    const shown = await outcome("default-src 'none'; script-src 'unsafe-inline'; img-src data:");
    check("refusal: a policy that blocks the probe lets it show", shown.status === "shown", shown.status);
    await s.context.close();
  });
}

async function selfNavigation(browser: Browser, origin: string, decoy: Decoy): Promise<void> {
  group("html lessons: a script that sets the frame's own address");
  await step("in the HTML runner", async () => {
    decoy.hits.length = 0;
    const s = await newSession(browser, origin, decoy);
    await openHtml(s, origin, typeFixture("html-navigate"), decoy.origin);
    await settle(s.page);
    await s.page.waitForTimeout(800);
    console.log(`  INFO  Chromium ${browser.version()}, HTML runner: leaked ${s.leaked.join(", ") || "nothing"}; second server received ${decoy.hits.join(", ") || "nothing"}`);
    check("navigate: no request was made (the runner page's frame-src 'self' stops it)", s.leaked.length === 0 && decoy.hits.length === 0, `leaked=${s.leaked.join(",")} hits=${decoy.hits.join(",")}`);
    await s.context.close();
  });
  await step("control", async () => {
    // The same frame, held by a page that has no frame-src. This is the case the runner page's policy covers.
    decoy.hits.length = 0;
    const s = await newSession(browser, origin, decoy);
    const fx = typeFixture("html-navigate");
    const html = assembleHtml(fx.lesson.files.map((f) => ({ ...f, content: f.content.split(DECOY_TOKEN).join(decoy.origin) }))).html;
    const q = new URLSearchParams({ src: `${origin}/lesson-frame.html`, csp: htmlFramePolicy(), html });
    await s.page.goto(`${decoy.origin}/control.html?${q.toString()}`);
    await s.page.waitForTimeout(1800);
    const reached = decoy.hits.some((h) => h.endsWith("/navigated"));
    console.log(`  INFO  control (no frame-src on the embedder): leaked ${s.leaked.map((u) => u.slice(0, 60)).join(", ") || "nothing"}`);
    check("navigate, control: without the embedder's frame-src the request is made", reached, `hits=${decoy.hits.join(",")}`);
    await s.context.close();
  });
}

async function wholeFlow(browser: Browser, origin: string, decoy: Decoy): Promise<void> {
  group("html lesson through the app: paste, recover, show, replacement link");
  await step("flow", async () => {
    const fx = typeFixture("html-external");
    const s = await newSession(browser, origin, decoy);
    await s.page.goto(`${origin}/`);
    await openPaste(s.page);
    await s.page.locator("#paste-input").fill(`Intro\n<iframe src="${fx.originalUrl}"></iframe>\nMore`);
    await s.page.locator("#paste-submit").click();
    const row = s.page.locator(".result-row").first();
    await row.locator(".status-word").waitFor();
    check("flow: the row is recoverable", ((await row.locator(".status-word").textContent()) ?? "") === "recoverable");
    check("flow: the row says the type runs on the HTML runner", ((await row.textContent()) ?? "").includes("HTML runner"));
    await row.getByRole("button", { name: /Recover this lesson/ }).click();
    const area = s.page.locator(".lesson-panel textarea").first();
    await area.waitFor();
    const capture = readFileSync(join(CAPTURES, fx.captureFile), "utf8");
    await area.evaluate((el, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text as string);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, capture);
    await s.page.locator(".lesson-panel").getByText(/Lesson found:/).waitFor({ timeout: TIMEOUT });
    const panelText = (await s.page.locator(".lesson-panel").textContent()) ?? "";
    check("flow: the panel shows the class and the HTML runner", panelText.includes("Fidelity class: runs with notes") && panelText.includes("sandboxed frame for web pages"), panelText.slice(0, 200));
    const runner = s.page.frameLocator(".lesson-panel iframe").first();
    await runner.locator("#run-state").filter({ hasText: /^Showing/ }).waitFor({ timeout: TIMEOUT });
    check("flow: the page is shown in the runner frame, inside the lesson frame", ((await runner.frameLocator('iframe[title="Archived web page"]').locator("h1").textContent()) ?? "").includes("External hosts"));
    check("flow: no request left the app's origin", s.leaked.length === 0, s.leaked.join(", "));
    const link = await s.page.locator(".lesson-panel .replacement textarea").first().inputValue();
    check("flow: the replacement link is the HTML runner's", link.includes("/html-runner.html#"), link.slice(0, 80));
    const snippet = await s.page.locator(".lesson-panel .replacement textarea").nth(1).inputValue();
    check("flow: the snippet holds it with sandbox=allow-scripts", snippet.includes("html-runner.html#") && snippet.includes('sandbox="allow-scripts"'));
    check("flow: the panel shows the archive provenance", panelText.includes("archived copy by its original author") && panelText.includes("web.archive.org"));
    const fresh = await newSession(browser, origin, decoy);
    await fresh.page.goto(link);
    await fresh.page.locator("#run-state").filter({ hasText: /^Showing/ }).waitFor({ timeout: TIMEOUT });
    check("flow: a fresh browser opens the link and shows the page", ((await fresh.frame.locator("h1").textContent()) ?? "").includes("External hosts"));
    check("flow: and no request left the app's origin", fresh.leaked.length === 0, fresh.leaked.join(", "));
    await fresh.context.close();
    await s.context.close();
  });
}

async function longHtml(browser: Browser, origin: string, decoy: Decoy): Promise<void> {
  group("html lesson over the link limit: the zip and the one-page download");
  await step("long", async () => {
    const fx = typeFixture("html-script");
    // Incompressible text, so that the encoded lesson is over the limit.
    let seed = 12345;
    const words = Array.from({ length: 6000 }, () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed.toString(36);
    }).join(" ");
    const lesson = {
      ...fx.lesson,
      name: "Long page",
      files: [
        { name: "index.html", content: `<!doctype html><html><body><h1>LONGMARK</h1><p id="out">waiting</p><p>${words}</p><script src="calc.js"><\/script></body></html>` },
        { name: "calc.js", content: "document.getElementById('out').textContent = 'long page script ran';\n" },
      ],
    };
    const capture = wrapLessonInCapturePage(lesson, { timestamp: fx.timestamp, originalUrl: fx.originalUrl });
    const s = await newSession(browser, origin, decoy);
    await s.page.goto(`${origin}/`);
    await openPaste(s.page);
    await s.page.locator("#paste-input").fill(`<iframe src="${fx.originalUrl}"></iframe>`);
    await s.page.locator("#paste-submit").click();
    await s.page.locator(".result-row").first().getByRole("button", { name: /Recover this lesson/ }).click();
    const area = s.page.locator(".lesson-panel textarea").first();
    await area.waitFor();
    await area.evaluate((el, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text as string);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, capture);
    const panel = s.page.locator(".lesson-panel");
    await panel.getByText(/Lesson found:/).waitFor({ timeout: TIMEOUT });
    const runner = s.page.frameLocator(".lesson-panel iframe").first();
    await runner.frameLocator('iframe[title="Archived web page"]').locator("h1", { hasText: "LONGMARK" }).waitFor({ timeout: TIMEOUT });
    check("long: over the link limit the lesson still shows on the page", true);
    check("long: no link is offered and the reason is given", (await panel.locator(".replacement textarea").count()) === 0 && ((await panel.locator(".replacement").textContent()) ?? "").includes("over the limit"));
    const [zipDownload] = await Promise.all([s.page.waitForEvent("download"), panel.getByRole("button", { name: /Download the lesson files/ }).click()]);
    const zip = unzipSync(new Uint8Array(readFileSync((await zipDownload.path())!)));
    check("long: the zip holds the files and a README", Object.keys(zip).sort().join(",") === "README.txt,calc.js,index.html", Object.keys(zip).join(","));
    const [pageDownload] = await Promise.all([s.page.waitForEvent("download"), panel.getByRole("button", { name: /Download one page that runs the lesson/ }).click()]);
    // The browser keeps a download under an artifact name with no extension, which it would show as text.
    const dir = mkdtempSync(join(tmpdir(), "afterclass-long-"));
    const file = join(dir, pageDownload.suggestedFilename());
    await pageDownload.saveAs(file);
    check("long: the download is named for the lesson and ends in .html", /^long-page\.html$/.test(pageDownload.suggestedFilename()), pageDownload.suggestedFilename());
    const text = readFileSync(file, "utf8");
    check("long: the page holds the policy with no origin and a sandboxed frame", text.includes("connect-src 'none'") && text.includes('sandbox="allow-scripts"') && !text.includes("allow-same-origin"));
    const fresh = await newSession(browser, origin, decoy);
    await fresh.page.goto(`file://${file}`);
    const inner = fresh.page.frameLocator("iframe");
    await inner.locator("h1", { hasText: "LONGMARK" }).waitFor({ timeout: TIMEOUT });
    await inner.locator("#out", { hasText: "long page script ran" }).waitFor({ timeout: TIMEOUT });
    check("long: the downloaded page, opened from disk, shows the lesson and its script ran", true);
    check("long: it shows the provenance", ((await fresh.page.locator("body").textContent()) ?? "").includes("archived copy by its original author"));
    check("long: it made no request", fresh.leaked.length === 0 && s.leaked.length === 0, `${fresh.leaked.join(",")} ${s.leaked.join(",")}`);
    await fresh.context.close();
    await s.context.close();
    rmSync(dir, { recursive: true, force: true });
  });
}

async function filesOnly(browser: Browser, origin: string, decoy: Decoy): Promise<void> {
  group("the six types that are read and offered as files only");
  for (const fx of FILES_ONLY_FIXTURES) {
    await step(fx.name, async () => {
      const s = await newSession(browser, origin, decoy);
      await s.page.goto(`${origin}/`);
      await openPaste(s.page);
      await s.page.locator("#paste-input").fill(`<iframe src="${fx.originalUrl}"></iframe>`);
      await s.page.locator("#paste-submit").click();
      const row = s.page.locator(".result-row").first();
      await row.locator(".status-word").waitFor();
      check(`${fx.type}: the row says it is not run here`, ((await row.textContent()) ?? "").includes("isn't run here"), ((await row.textContent()) ?? "").slice(0, 160));
      await row.getByRole("button", { name: /Recover this lesson/ }).click();
      const area = s.page.locator(".lesson-panel textarea").first();
      await area.waitFor();
      const capture = readFileSync(join(CAPTURES, fx.captureFile), "utf8");
      await area.evaluate((el, text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text as string);
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, capture);
      await s.page.locator(".lesson-panel").getByText(/Lesson found:/).waitFor({ timeout: TIMEOUT });
      const panel = s.page.locator(".lesson-panel");
      const text = (await panel.textContent()) ?? "";
      check(`${fx.type}: the class is can't run here and the cause is the type`, text.includes("Fidelity class: can't run here") && text.includes(`type ${fx.type}`), text.slice(0, 220));
      check(`${fx.type}: it says the type isn't run here`, text.includes("isn't run here"));
      const files = await panel.locator("pre.readonly-file").allTextContents();
      check(`${fx.type}: every file is shown as read-only text`, files.length === fx.lesson.files.length && files.every((t, i) => t === fx.lesson.files[i]!.content), `${files.length}`);
      check(`${fx.type}: the provenance is shown`, text.includes("archived copy by its original author") && text.includes("Capture date"));
      check(`${fx.type}: there is no runner frame and no Run or Refresh control`, (await panel.locator("iframe").count()) === 0 && (await panel.getByRole("button", { name: /^(Run|Refresh|Stop)$/ }).count()) === 0);
      // The zip of the files.
      const [download] = await Promise.all([s.page.waitForEvent("download"), panel.getByRole("button", { name: /Download the lesson files/ }).click()]);
      const zip = unzipSync(new Uint8Array(readFileSync((await download.path())!)));
      const names = Object.keys(zip).sort();
      check(`${fx.type}: the zip holds each file and a README with the provenance`, fx.lesson.files.every((f) => names.includes(f.name)) && names.includes("README.txt") && strFromU8(zip["README.txt"]!).includes("archived copy by its original author"), names.join(","));
      // The replacement link shows the same read-only lesson.
      const link = await panel.locator(".replacement textarea").first().inputValue();
      check(`${fx.type}: its replacement link opens the Python runner page, which shows the files read-only`, link.includes("/runner.html#"));
      const fresh = await newSession(browser, origin, decoy);
      await fresh.page.goto(link);
      await fresh.page.locator("#fidelity-note").filter({ hasText: "can't run here" }).waitFor({ timeout: TIMEOUT });
      const readOnly = await fresh.page.locator(".editor textarea").evaluateAll((els) => els.every((e) => (e as HTMLTextAreaElement).readOnly));
      check(`${fx.type}: the link's page says can't run here, has read-only files and no Run control`, readOnly && !(await fresh.page.locator("#run").isVisible()), "");
      check(`${fx.type}: no request left the app's origin`, s.leaked.length === 0 && fresh.leaked.length === 0, `${s.leaked.join(",")} ${fresh.leaked.join(",")}`);
      await fresh.context.close();
      await s.context.close();
    });
  }
}

async function main(): Promise<void> {
  const served: DistServer = await serveDist({ indexDir: join(ROOT, "tests", "fixtures", "index") });
  const decoy = await startDecoy();
  const browser = await chromium.launch();
  console.log(`Chromium ${browser.version()}`);
  try {
    await htmlShapesOff(browser, served.origin, decoy);
    await optIns(browser, served.origin, decoy);
    await refreshAndRefusal(browser, served.origin, decoy);
    await selfNavigation(browser, served.origin, decoy);
    await wholeFlow(browser, served.origin, decoy);
    await longHtml(browser, served.origin, decoy);
    await filesOnly(browser, served.origin, decoy);
  } finally {
    await browser.close();
    await served.close();
    await decoy.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
  if (failed.length > 0) {
    for (const f of failed) console.log(`FAILED [${f.group}] ${f.name}: ${f.detail}`);
    process.exit(1);
  }
}

void main();
