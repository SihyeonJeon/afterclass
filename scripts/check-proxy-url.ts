/**
 * Checks the proxy address the Pages workflow passes to the build. Empty is fine (no proxy).
 * Anything else has to be an https address with no credentials, query or fragment. Exits 1 with
 * one message when it is not. Run by `.github/workflows/pages.yml` before the build.
 */

import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { PROXY_URL as DOCUMENTED } from "../core/src/product";
import { validateProxyUrl } from "../core/src/proxy-config";

export function checkProxyUrl(raw: string | undefined, documented: string | undefined = DOCUMENTED): { ok: boolean; line: string } {
  const r = validateProxyUrl(raw, { strictHttps: true });
  if (!r.ok) return { ok: false, line: `PROXY_URL is not usable: ${r.message}` };
  // The documents follow PROXY_URL in core/src/product.ts. A build that uses a different address would make them wrong.
  if (r.url !== undefined && r.url !== documented) {
    return { ok: false, line: "PROXY_URL differs from PROXY_URL in core/src/product.ts, which the documents follow. Set the constant to the same address and run `npm run build:docs`." };
  }
  return { ok: true, line: r.url === undefined ? "PROXY_URL is empty: the build uses the manual step only." : `PROXY_URL is a valid https address (${new URL(r.url).origin}).` };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = checkProxyUrl(process.env.PROXY_URL ?? process.env.VITE_PROXY_URL);
  console.log(result.line);
  if (!result.ok) process.exit(1);
}
