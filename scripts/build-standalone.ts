/**
 * Writes dist/standalone/template.html, the page behind the "one page that runs the lesson"
 * download (Req 45). Run after `vite build`: `npm run build` does both.
 *
 * The template is the Runner page with everything it loads written into the one file:
 *  - the Runner code, built again as a single script (an IIFE) from app/src/runner/runner-main.ts;
 *  - the Runner's stylesheet in a <style>;
 *  - the stock engine (Skulpt 1.2.0) as two inline scripts;
 *  - the fork engine and Processing as non-executing data blocks, which the engine loader runs
 *    by creating an inline script when a lesson needs them (app/src/runner/engine-loader.ts);
 *  - one non-executing block that holds the lesson's fragment. It holds a placeholder here. The
 *    app replaces it in the visitor's browser (app/src/ui/long-lesson.ts), so the template has no lesson.
 *
 * The page's policy allows scripts and styles only by hash, with connect-src none. A hash is of the text
 * the browser parses, so line ends are normalised to LF before hashing and writing, as the HTML
 * parser does. The script stops when a file that goes into a script block holds `</script` or `<!--`.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { PRODUCT_NAME } from "../core/src/product";
import { FRAGMENT_PLACEHOLDER, PROVENANCE_PLACEHOLDER } from "../app/src/ui/long-lesson";
import { FORK_SCRIPTS, standalonePolicy } from "./standalone-parts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const app = join(root, "app");

const STOCK_SCRIPTS = ["vendor/skulpt/skulpt.min.js", "vendor/skulpt/skulpt-stdlib.js"] as const;

const lf = (text: string): string => text.replace(/\r\n?/g, "\n");
const sha256 = (text: string): string => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;

/** Text safe to put between <script> tags, or an error naming the file. */
function checkedScriptText(text: string, label: string): string {
  const t = lf(text);
  if (/<\/script/i.test(t) || /<!--/.test(t)) throw new Error(`${label} holds "</script" or "<!--", so it cannot be put in a script block.`);
  return t;
}

async function runnerScript(): Promise<string> {
  const result = await build({
    configFile: false,
    root: app,
    logLevel: "warn",
    publicDir: false,
    build: {
      write: false,
      minify: true,
      target: "es2022",
      lib: { entry: join(app, "src/runner/runner-main.ts"), formats: ["iife"], name: "AfterclassRunner", fileName: "runner-main" },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]) as { output: { type: string; fileName: string; code?: string }[] }[];
  const chunk = outputs[0]!.output.find((o) => o.type === "chunk" && o.code !== undefined);
  if (chunk?.code === undefined) throw new Error("The Runner script was not built.");
  return chunk.code;
}

function find(pattern: RegExp, text: string, what: string): RegExpExecArray {
  const m = pattern.exec(text);
  if (m === null) throw new Error(`dist/runner.html has no ${what}; run vite build first.`);
  return m;
}

export async function buildStandalone(): Promise<{ path: string; bytes: number; scripts: number }> {
  const runnerHtml = readFileSync(join(dist, "runner.html"), "utf8");
  const cssHref = find(/<link rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/, runnerHtml, "stylesheet link")[1]!;
  // The typefaces are files next to the stylesheet. The page has no server, so each becomes a data: address
  // (the page's policy allows font-src data: and nothing else).
  const css = lf(readFileSync(join(dist, "assets", cssHref.split("/").pop()!), "utf8")).replace(
    /url\((?:\.\/|\/?assets\/)?([A-Za-z0-9._-]+\.woff2)\)/g,
    (_whole, file: string) => `url(data:font/woff2;base64,${readFileSync(join(dist, "assets", file)).toString("base64")})`,
  );
  if (/url\((?!data:)/.test(css)) throw new Error("The stylesheet still has an address that is not a data: address.");
  if (/<\/style/i.test(css)) throw new Error("The stylesheet holds </style.");

  const iife = checkedScriptText(await runnerScript(), "the Runner script");
  const stock = STOCK_SCRIPTS.map((p) => ({ path: p, text: checkedScriptText(readFileSync(join(dist, p), "utf8"), p) }));
  const fork = FORK_SCRIPTS.map((p) => ({ path: p, text: checkedScriptText(readFileSync(join(dist, p), "utf8"), p) }));

  // Every script that runs: the inline ones now, the fork's when the loader creates them.
  const scriptHashes = [...stock.map((s) => sha256(s.text)), ...fork.map((s) => sha256(s.text)), sha256(iife)];
  const policy = standalonePolicy(scriptHashes, [sha256(css)]);

  let html = runnerHtml
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, "")
    .replace(/<link rel="stylesheet"[^>]*>\s*/, "")
    .replace(/<link rel="modulepreload"[^>]*>\s*/g, "")
    .replace(/<script type="module"[^>]*><\/script>\s*/g, "")
    .replace(/<script src="[^"]*vendor\/skulpt\/[^"]*"><\/script>\s*/g, "");
  if (/<script[^>]*\ssrc=/.test(html)) throw new Error("A script that loads from a file is left in the template.");
  if (!html.includes('<meta charset="utf-8">')) throw new Error("dist/runner.html has no charset meta.");

  const notice =
    `<!-- This page holds the ${PRODUCT_NAME} runner, Skulpt 1.2.0 (MIT), Trinket's Skulpt fork 0.11.1.34 (MIT), processing.sk (MIT) and Processing.js (MIT). " +
    "Licences and sources: THIRD_PARTY_NOTICES.md on the site that made this page. -->`;
  html = html.replace(
    '<meta charset="utf-8">',
    `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${policy}">\n  ${notice}\n  <style>${css}</style>`,
  );
  html = html.replace("<body>", `<body>\n${PROVENANCE_PLACEHOLDER}`);

  const tail = [
    ...stock.map((s) => `<script>${s.text}</script>`),
    ...fork.map((s) => `<script type="text/plain" data-src="${s.path}">${s.text}</script>`),
    `<script type="text/plain" id="afterclass-standalone-fragment">${FRAGMENT_PLACEHOLDER}</script>`,
    `<script>${iife}</script>`,
  ].join("\n");
  if (!html.includes("</body>")) throw new Error("dist/runner.html has no </body>.");
  html = html.replace("</body>", () => `${tail}\n</body>`);

  if (html.split(FRAGMENT_PLACEHOLDER).length !== 2) throw new Error("The fragment placeholder must appear once.");
  const outDir = join(dist, "standalone");
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, "template.html");
  writeFileSync(path, html, "utf8");
  return { path, bytes: Buffer.byteLength(html, "utf8"), scripts: scriptHashes.length };
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  buildStandalone().then(
    (r) => console.log(`standalone template: ${r.path} (${r.bytes} bytes, ${r.scripts} script hashes)`),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
