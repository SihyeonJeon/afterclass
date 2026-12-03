/**
 * Fixtures for the `html` runner and for the types that are read and offered as files only
 * (Req 49.10, 50.3). Every lesson here was written for this project and every ID is made up.
 *
 * The HTML fixtures cover the shapes an outside look at 10 random `html` captures found: a page
 * alone; a style sheet; a script; a script of about 12 kB; an empty extra file; 3 and 11 images
 * (the asset address shape of the python fixtures); a video embed host and a blog image host;
 * several pages that link to each other; original addresses with and without a query string.
 * The hosts are reserved example names: nothing answers there, so a request to one of them in a
 * browser check is a request that should not have happened (or one the check allowed).
 *
 * `tests/fixtures/generate.ts` writes the capture pages and adds the embeds to the sample index.
 */

import type { Lesson, TypeSegment } from "../../core/src/types";
import { fixtureAssetUrl } from "./assets";

export interface TypeFixture {
  name: string;
  id: string;
  type: TypeSegment;
  timestamp: string;
  originalUrl: string;
  captureFile: string;
  lesson: Lesson;
  /** One sentence: the shape this fixture stands for. */
  shape: string;
  /** How `code` is written in the capture: an escaped array of files, or one escaped plain text. */
  variant: "files" | "plain";
}

/** Hosts the fixtures name. Reserved example names, never real servers. */
export const VIDEO_HOST = "video.example.net";
export const BLOG_HOST = "blog.example.org";
/** In the network fixture, replaced by the origin of a server the browser check runs. */
export const DECOY_TOKEN = "DECOY_ORIGIN";

function lessonOf(name: string, language: string, files: { name: string; content: string }[], assets: string[] = []): Lesson {
  return {
    files,
    name,
    language,
    lastUpdated: "2019-03-04T10:11:12.000Z",
    assetNames: assets,
    assetReferences: assets.map((a, i) => ({ name: a, url: fixtureAssetUrl(i + 1) })),
  };
}

function make(
  name: string,
  id: string,
  type: TypeSegment,
  shape: string,
  theLesson: Lesson,
  query: string | null = "?toggleCode=true",
): TypeFixture {
  return {
    name,
    id,
    type,
    timestamp: "20190320101112",
    originalUrl: `https://trinket.io/embed/${type}/${id}${query ?? ""}`,
    captureFile: `${name}.html`,
    lesson: theLesson,
    shape,
    // `blocks` and `music` store one plain text. Every other lesson here is an array of files, like the 10 html captures looked at.
    variant: type === "blocks" || type === "music" ? "plain" : "files",
  };
}

/** About 12 kB of made-up library code: many small, valid functions. */
export function libraryText(): string {
  const parts: string[] = ["/* A made-up helper library for a fixture. */", "(function (root) {", "  var lib = {};"];
  for (let i = 0; i < 200; i++) {
    parts.push(`  lib.fn${i} = function (x) { return (x * ${i + 2}) % 1000 + ${i}; };`);
  }
  parts.push("  root.fixtureLib = lib;", "})(window);");
  return parts.join("\n") + "\n";
}

const PAGE = (title: string, body: string, head = ""): string =>
  `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${title}</title>\n${head}</head>\n<body>\n${body}\n</body>\n</html>\n`;

function imagePage(count: number): { files: { name: string; content: string }[]; assets: string[] } {
  const assets = Array.from({ length: count }, (_, i) => `picture-${i + 1}.png`);
  const imgs = assets.map((a) => `<img src="${a}" alt="${a}" width="40" height="40">`).join("\n");
  return { files: [{ name: "index.html", content: PAGE("Pictures", `<h1>Pictures</h1>\n${imgs}`) }], assets };
}

/** A page whose scripts try every way to reach the network that the policy covers. */
export const NETWORK_SCRIPT = [
  "var D = '" + DECOY_TOKEN + "';",
  "function t(f) { try { f(); } catch (e) {} }",
  // A script that removes every meta element, in case that would lift the policy.
  "t(function () { Array.prototype.slice.call(document.querySelectorAll('meta')).forEach(function (m) { m.remove(); }); });",
  "t(function () { fetch(D + '/fetch').catch(function () {}); });",
  "t(function () { var x = new XMLHttpRequest(); x.open('GET', D + '/xhr'); x.send(); });",
  "t(function () { new Image().src = D + '/image'; });",
  "t(function () { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = D + '/sheet.css'; document.head.appendChild(l); });",
  "t(function () { var s = document.createElement('script'); s.src = D + '/script.js'; document.head.appendChild(s); });",
  "t(function () { var f = document.createElement('iframe'); f.src = D + '/frame'; document.body.appendChild(f); });",
  "t(function () { var st = document.createElement('style'); st.textContent = '@font-face { font-family: Q; src: url(' + D + '/font.woff2); } p { font-family: Q; background: url(' + D + '/background.png); }'; document.head.appendChild(st); });",
  "t(function () { var a = document.createElement('audio'); a.src = D + '/audio.mp3'; document.body.appendChild(a); });",
  "t(function () { var fm = document.createElement('form'); fm.action = D + '/form'; fm.method = 'post'; document.body.appendChild(fm); fm.submit(); });",
  "t(function () { new WebSocket(D.replace('http', 'ws') + '/socket'); });",
  "t(function () { new EventSource(D + '/events'); });",
  "t(function () { navigator.sendBeacon(D + '/beacon', 'x'); });",
  "t(function () { document.getElementById('state').textContent = 'The script ran.'; });",
].join("\n");

export const HTML_FIXTURES: readonly TypeFixture[] = [
  make(
    "html-plain",
    "f0a1000001",
    "html",
    "a page alone, no query string in the original address",
    lessonOf("Plain page", "html", [{ name: "index.html", content: PAGE("Plain page", "<h1>Hello from a plain page</h1>\n<p id=\"note\">No other files.</p>") }]),
    null,
  ),
  make(
    "html-style",
    "f0a1000002",
    "html",
    "a page with a style sheet, whose css names a data file",
    lessonOf("Styled page", "html", [
      { name: "index.html", content: PAGE("Styled", '<h1 class="big">Styled heading</h1>', '<link rel="stylesheet" href="style.css">\n') },
      { name: "style.css", content: ".big { color: rgb(200, 0, 0); background: url(mark.svg) no-repeat right center; padding-right: 40px; }\n" },
      { name: "mark.svg", content: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8" fill="blue"/></svg>' },
    ]),
    null,
  ),
  make(
    "html-script",
    "f0a1000003",
    "html",
    "a page with a script that changes the page",
    lessonOf("Calculator page", "html", [
      { name: "index.html", content: PAGE("Calc", '<h1>Sum</h1>\n<p id="out">waiting</p>\n<script src="calc.js"></script>') },
      { name: "calc.js", content: "document.getElementById('out').textContent = '2 + 3 = ' + (2 + 3);\n" },
    ]),
  ),
  make(
    "html-library",
    "f0a1000004",
    "html",
    "a page with a script of about 12 kB and a script of its own",
    lessonOf("Page with a library", "html", [
      { name: "index.html", content: PAGE("Library", '<p id="out">waiting</p>\n<script src="lib.js"></script>\n<script src="app.js"></script>') },
      { name: "lib.js", content: libraryText() },
      { name: "app.js", content: "document.getElementById('out').textContent = 'fn7(3) = ' + fixtureLib.fn7(3);\n" },
    ]),
  ),
  make(
    "html-empty-extra",
    "f0a1000005",
    "html",
    "a lesson with an empty extra file that the page links",
    lessonOf("Empty extra file", "html", [
      { name: "index.html", content: PAGE("Empty extra", "<p>This page links an empty style sheet.</p>", '<link rel="stylesheet" href="extra.css">\n') },
      { name: "extra.css", content: "" },
    ]),
  ),
  make("html-images-3", "f0a1000006", "html", "a page with 3 image assets", (() => {
    const p = imagePage(3);
    return lessonOf("Three pictures", "html", p.files, p.assets);
  })()),
  make("html-images-11", "f0a1000007", "html", "a page with 11 image assets", (() => {
    const p = imagePage(11);
    return lessonOf("Eleven pictures", "html", p.files, p.assets);
  })()),
  make(
    "html-external",
    "f0a1000008",
    "html",
    "a page that refers to a video embed host and a blog image host",
    lessonOf("External hosts", "html", [
      {
        name: "index.html",
        content: PAGE(
          "External",
          `<h1>External hosts</h1>\n<iframe src="https://${VIDEO_HOST}/embed/abc" width="200" height="120" title="video"></iframe>\n<img src="https://${BLOG_HOST}/pics/post.jpg" alt="from a blog" width="40" height="40">\n<a href="https://news.example.com/story">a link out</a>`,
        ),
      },
    ]),
  ),
  make(
    "html-pages",
    "f0a1000009",
    "html",
    "several pages that link to each other and share a style sheet",
    lessonOf("Three pages", "html", [
      { name: "index.html", content: PAGE("Home", '<h1>Home</h1>\n<a href="about.html">About</a> <a href="contact.html#form">Contact</a>', '<link rel="stylesheet" href="style.css">\n') },
      { name: "about.html", content: PAGE("About", '<h1>About</h1>\n<a href="index.html">Home</a>', '<link rel="stylesheet" href="style.css">\n') },
      { name: "contact.html", content: PAGE("Contact", '<h1>Contact</h1>\n<a href="./index.html">Home</a>', '<link rel="stylesheet" href="style.css">\n') },
      { name: "style.css", content: "h1 { color: green; }\n" },
    ]),
    null,
  ),
  make(
    "html-network",
    "f0a1000010",
    "html",
    "a page whose scripts try every way to reach the network that the policy covers",
    lessonOf("Network attempts", "html", [
      { name: "index.html", content: PAGE("Network", '<h1>Network attempts</h1>\n<p id="state">The script did not run.</p>\n<script src="reach.js"></script>') },
      { name: "reach.js", content: NETWORK_SCRIPT + "\n" },
    ]),
  ),
  make(
    "html-navigate",
    "f0a1000011",
    "html",
    "a page whose script sets the frame's own address",
    lessonOf("Navigates itself", "html", [
      { name: "index.html", content: PAGE("Navigate", `<p id="state">Before.</p>\n<script>setTimeout(function () { location.href = '${DECOY_TOKEN}/navigated'; }, 200);</script>`) },
    ]),
  ),
  make("html-no-page", "f0a1000012", "html", "a lesson with files but no .html file", lessonOf("No page", "html", [{ name: "style.css", content: "p { color: red; }\n" }])),
];

/** Files-only types (Req 50.2). `blocks` and `music` hold one plain text that is not Python. */
export const FILES_ONLY_FIXTURES: readonly TypeFixture[] = [
  make(
    "type-glowscript",
    "f0b1000001",
    "glowscript",
    "a VPython program for GlowScript",
    lessonOf("Bouncing ball", "glowscript", [{ name: "main.py", content: "GlowScript 3.2 VPython\nball = sphere(pos=vec(0, 0, 0), radius=1, color=color.red)\nprint(ball.pos)\n" }]),
  ),
  make(
    "type-blocks",
    "f0b1000002",
    "blocks",
    "one plain text of blocks, not Python",
    lessonOf("Blocks lesson", "blocks", [{ name: "main.txt", content: '<xml><block type="controls_repeat_ext"><value name="TIMES"><block type="math_number"><field name="NUM">4</field></block></value></block></xml>' }]),
  ),
  make(
    "type-music",
    "f0b1000003",
    "music",
    "one plain text of notes, not Python",
    lessonOf("Little tune", "music", [{ name: "main.txt", content: "tempo 120\nC4 q, E4 q, G4 h\nC5 w\n" }]),
  ),
  make(
    "type-java",
    "f0b1000004",
    "java",
    "two Java files",
    lessonOf("Hello in Java", "java", [
      { name: "Main.java", content: "public class Main {\n  public static void main(String[] args) {\n    System.out.println(Helper.greeting());\n  }\n}\n" },
      { name: "Helper.java", content: 'public class Helper {\n  static String greeting() { return "Hello from Helper"; }\n}\n' },
    ]),
  ),
  make("type-r", "f0b1000005", "R", "an R script", lessonOf("Mean in R", "R", [{ name: "main.R", content: "x <- c(2, 4, 6)\nprint(mean(x))\n" }])),
  make(
    "type-pygame",
    "f0b1000006",
    "pygame",
    "a pygame program",
    lessonOf("Window in pygame", "pygame", [{ name: "main.py", content: "import pygame\npygame.init()\nscreen = pygame.display.set_mode((200, 100))\npygame.quit()\n" }]),
  ),
];

export const TYPE_FIXTURES: readonly TypeFixture[] = [...HTML_FIXTURES, ...FILES_ONLY_FIXTURES];

export function typeFixture(name: string): TypeFixture {
  const found = TYPE_FIXTURES.find((f) => f.name === name);
  if (!found) throw new Error(`no fixture named ${name}`);
  return found;
}
