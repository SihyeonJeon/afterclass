/**
 * Checks the proxy address the Pages workflow passes to the build (the repository variable `VITE_PROXY_URL`).
 * Empty is fine: the build then uses the constant in core/src/product.ts, or the manual step when that is unset.
 * Anything else has to be an https address with no credentials, query or fragment. Exits 1 with
 * one message when it is not. Run by `.github/workflows/pages.yml` before the build.
 */

import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { PROXY_URL as DOCUMENTED } from "../core/src/product";
import { NO_PROXY, validateProxyUrl } from "../core/src/proxy-config";

const sameAddress = (a: string, b: string): boolean => new URL(a).href === new URL(b).href;

export function checkProxyUrl(raw: string | undefined, ...rest: [documented?: string | undefined]): { ok: boolean; line: string } {
  // An explicit `undefined` means "no constant"; leaving the argument out means the one in product.ts.
  const documented = rest.length > 0 ? rest[0] : DOCUMENTED;
  if (raw?.trim() === NO_PROXY) return { ok: false, line: "VITE_PROXY_URL is `none`, which builds without a proxy for local browser checks. Leave the variable empty or set the Worker address." };
  const r = validateProxyUrl(raw, { strictHttps: true });
  if (!r.ok) return { ok: false, line: `VITE_PROXY_URL is not usable: ${r.message}` };
  // The documents follow PROXY_URL in core/src/product.ts. A build that uses a different address would make them wrong.
  if (r.url !== undefined && (documented === undefined || !sameAddress(r.url, documented))) {
    return { ok: false, line: "VITE_PROXY_URL differs from PROXY_URL in core/src/product.ts, which the documents follow. Set the constant to the same address and run `npm run build:docs`." };
  }
  if (r.url === undefined) {
    // An empty variable is accepted. The build then takes the constant (core/src/proxy-config.ts, resolveProxyUrl).
    return {
      ok: true,
      line:
        documented === undefined
          ? "VITE_PROXY_URL is empty and PROXY_URL in core/src/product.ts is not set: the build uses the manual step only."
          : `VITE_PROXY_URL is empty: the build uses ${new URL(documented).origin} from PROXY_URL in core/src/product.ts.`,
    };
  }
  return { ok: true, line: `VITE_PROXY_URL is a valid https address (${new URL(r.url).origin}).` };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = checkProxyUrl(process.env.VITE_PROXY_URL);
  console.log(result.line);
  if (!result.ok) process.exit(1);
}
