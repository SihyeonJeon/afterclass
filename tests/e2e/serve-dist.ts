/**
 * A static server for `dist/` that behaves like GitHub Pages: CORS `*` (the sandboxed runner frame
 * has an opaque origin, so its font and script requests need it), no directory listing, no caching.
 * Shared by the single Playwright check and the screenshot script.
 */

import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
export const DIST = join(ROOT, "dist");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

export interface DistServer {
  origin: string;
  /** Every path requested, in order (for "no request for lesson data" checks). */
  requested: string[];
  close(): Promise<void>;
}

export interface ServeOptions {
  /** Serve this folder's files under /index/ instead of the built index (the fixtures' made-up IDs). */
  indexDir?: string;
  /** Serve this folder instead of `dist/` (a build of another commit, for a before-and-after measurement). */
  distDir?: string;
  /** Fixed port, for the Playwright web server. Default: any free port. */
  port?: number;
}

export async function serveDist(options: ServeOptions = {}): Promise<DistServer> {
  const dist = options.distDir ?? DIST;
  if (!existsSync(join(dist, "index.html"))) throw new Error(`${dist}/index.html is missing; run \`npm run build\` first`);
  const requested: string[] = [];
  const server: Server = createServer((req, res) => {
    void (async () => {
      const path0 = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      requested.push(path0);
      const path = path0.endsWith("/") ? path0 + "index.html" : path0;
      const overlay = options.indexDir !== undefined && path.startsWith("/index/");
      const root = overlay ? (options.indexDir as string) : dist;
      const file = normalize(join(root, overlay ? path.slice("/index/".length) : path));
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "no-store");
      if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain");
        res.end("not found");
        return;
      }
      res.setHeader("Content-Type", MIME[extname(file)] ?? "application/octet-stream");
      res.end(await readFile(file));
    })().catch(() => {
      res.statusCode = 500;
      res.end("error");
    });
  });
  const origin = await new Promise<string>((ok, fail) => {
    server.once("error", fail);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      const a = server.address();
      if (a === null || typeof a === "string") return fail(new Error("no address"));
      ok(`http://127.0.0.1:${a.port}`);
    });
  });
  return { origin, requested, close: () => new Promise((ok) => server.close(() => ok())) };
}
