/**
 * Writes README.md from docs/README.template.md: `npm run build:docs`.
 * The `<!-- live-url -->` block of docs/submission.md is written from LIVE_URL too.
 * Placeholders: {{PRODUCT_NAME}}, {{LIVE_URL_LINE}}, {{INDEX_TOTALS}}, {{CAPTURE_CUTOFF}}, {{ENGINE_TABLE}}.
 * The name and the live address come from core/src/product.ts (the one place they are set); the index
 * totals come from app/public/index/manifest.json and the engine table from docs/engine-table.json,
 * so the README cannot drift from the measurements. tests/app/readme.test.ts checks it is current.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { LIVE_URL, PRODUCT_NAME } from "../core/src/product";
import { resolveProxyUrl, writeProxyBlocks } from "../core/src/proxy-config";
import { SENSE_HAT_API } from "../core/src/sense-hat-api";
import { typeCounts } from "../core/src/type-support";
import { REPO_ROOT } from "./config";

interface Row {
  fixture: string;
  engine: string;
  result: { kind: string; errorType?: string };
}

/** Documents that hold marked proxy blocks besides the README. */
export const PROXY_DOCS = ["docs/submission.md", "docs/kiro-usage.md", "docs/adapter-contract.md", "proxy/README.md"];
export const SENSE_DOC = "docs/runtime-fidelity.md";

/** The Sense HAT name table of docs/runtime-fidelity.md, from `core/src/sense-hat-api.ts`. */
export function senseHatApiTable(): string {
  const lines = ["| Where | Supported by the emulator | Not supported (ends the run with an AttributeError that names it) |", "| --- | --- | --- |"];
  for (const g of SENSE_HAT_API) {
    const names = Object.entries(g.names);
    const yes = names.filter(([, s]) => s === "supported").map(([n]) => `\`${n}\``).join(", ");
    const no = names.filter(([, s]) => s !== "supported").map(([n]) => `\`${n}\``).join(", ");
    lines.push(`| ${g.owner} | ${yes} | ${no === "" ? "none" : no} |`);
  }
  return lines.join("\n");
}

export function writeSenseHatTable(text: string): string {
  return text.replace(/(<!-- sensehat:api -->)[\s\S]*?(<!-- \/sensehat:api -->)/, `$1\n${senseHatApiTable()}\n$2`);
}

export function liveUrlLine(url: string | undefined): string {
  return url === undefined || url === ""
    ? "<!-- live-url -->Live site: not published yet (set `LIVE_URL` in `core/src/product.ts`).<!-- /live-url -->"
    : `<!-- live-url -->Live site: ${url}<!-- /live-url -->`;
}

/** The live address as text for `docs/submission.md`: the address, or the placeholder that names where to set it. */
export function liveUrlText(url: string | undefined): string {
  return url === undefined || url === "" ? "not published yet (set `LIVE_URL` in `core/src/product.ts`, then run `npm run build:docs`)" : url;
}

/** Replaces the body of the `<!-- live-url -->` marked block of `text` (Req 58.8). */
export function writeLiveUrlBlock(text: string, url: string | undefined): string {
  return text.replace(/(<!-- live-url -->)[\s\S]*?(<!-- \/live-url -->)/g, `$1${liveUrlText(url)}$2`);
}

export function indexTotals(manifest: { entryCount: number; totalsByType?: Record<string, number> }): string {
  const c = typeCounts(manifest.totalsByType ?? {});
  const n = (v: number): string => v.toLocaleString("en-US");
  const lines = ["| Type | Embed IDs with a capture | What the page does with it |", "| --- | --- | --- |"];
  for (const r of c.rows) lines.push(`| ${r.type} | ${n(r.count)} | ${r.label} |`);
  lines.push(`| **Types the page runs** | **${n(c.runs)}** | python, python3, html |`);
  lines.push(`| **Types it reads and offers as files only** | **${n(c.filesOnly)}** | glowscript, blocks, pygame, music, java, R |`);
  lines.push(`| **Total** | **${n(manifest.entryCount)}** | |`);
  return lines.join("\n");
}

export function engineTable(rows: Row[]): string {
  const names = [...new Set(rows.map((r) => r.fixture))];
  const cell = (fixture: string, engine: string): string => {
    const r = rows.find((x) => x.fixture === fixture && x.engine === engine);
    if (r === undefined) return "not run";
    return r.result.kind === "finished normally" ? "finished normally" : `failed${r.result.errorType !== undefined ? ` (${r.result.errorType})` : ""}`;
  };
  const lines = ["| Fixture | Skulpt 1.2.0 | Trinket's fork 0.11.1.34 |", "| --- | --- | --- |"];
  for (const n of names) lines.push(`| ${n} | ${cell(n, "stock")} | ${cell(n, "fork")} |`);
  return lines.join("\n");
}

export function renderReadme(
  template: string,
  data: { manifest: { entryCount: number; totalsByType?: Record<string, number>; captureCutoff?: string }; rows: Row[] },
  proxyUrl: string | undefined = resolveProxyUrl({}),
): string {
  const cutoff = data.manifest.captureCutoff ?? "";
  const cutoffText = /^\d{14}$/.test(cutoff) ? `${cutoff.slice(0, 4)}-${cutoff.slice(4, 6)}-${cutoff.slice(6, 8)}` : "not recorded";
  return writeProxyBlocks(template, proxyUrl)
    .replaceAll("{{PRODUCT_NAME}}", PRODUCT_NAME)
    .replaceAll("{{LIVE_URL_LINE}}", liveUrlLine(LIVE_URL))
    .replaceAll("{{INDEX_TOTALS}}", indexTotals(data.manifest))
    .replaceAll("{{CAPTURE_CUTOFF}}", cutoffText)
    .replaceAll("{{ENGINE_TABLE}}", engineTable(data.rows));
}

export function readReadmeInputs(root: string): { template: string; manifest: never; rows: Row[] } {
  const template = readFileSync(join(root, "docs", "README.template.md"), "utf8");
  const manifest = JSON.parse(readFileSync(join(root, "app", "public", "index", "manifest.json"), "utf8")) as never;
  const rows = (JSON.parse(readFileSync(join(root, "docs", "engine-table.json"), "utf8")) as { rows: Row[] }).rows;
  return { template, manifest, rows };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { template, manifest, rows } = readReadmeInputs(REPO_ROOT);
  const proxyUrl = resolveProxyUrl({ VITE_PROXY_URL: process.env.VITE_PROXY_URL });
  writeFileSync(join(REPO_ROOT, "README.md"), renderReadme(template, { manifest, rows }, proxyUrl), "utf8");
  console.log("Wrote README.md");
  for (const file of PROXY_DOCS) {
    const path = join(REPO_ROOT, file);
    const before = readFileSync(path, "utf8");
    const after = writeLiveUrlBlock(writeProxyBlocks(before, proxyUrl), LIVE_URL);
    if (after !== before) writeFileSync(path, after, "utf8");
    console.log(`${after !== before ? "Wrote" : "Unchanged:"} ${file}`);
  }
  const sensePath = join(REPO_ROOT, SENSE_DOC);
  const senseBefore = readFileSync(sensePath, "utf8");
  const senseAfter = writeSenseHatTable(senseBefore);
  if (senseAfter !== senseBefore) writeFileSync(sensePath, senseAfter, "utf8");
  console.log(`${senseAfter !== senseBefore ? "Wrote" : "Unchanged:"} ${SENSE_DOC}`);
}
