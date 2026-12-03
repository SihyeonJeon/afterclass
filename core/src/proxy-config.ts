/**
 * The one fact about the fetch proxy: is an address configured, and which. Pure: no DOM, no
 * network. The build (`vite.config.ts`), the app (`app/src/config.ts`), the workflow check
 * (`scripts/check-proxy-url.ts`) and the document writer (`scripts/build-docs.ts`) all ask
 * this module, so the page and the text about the page cannot disagree.
 */

import { PROXY_URL as PRODUCT_PROXY_URL } from "./product";

export type ProxyUrlCheck = { ok: true; url: string | undefined } | { ok: false; message: string };

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Checks a proxy address. Empty or unset means no proxy. Otherwise it has to be an `https` URL
 * with no username or password, no query and no fragment. A loopback `http` address (for a local
 * check with `npm run proxy:local`) passes unless `strictHttps` is set. The message never echoes
 * the part of the value that could hold a credential.
 */
export function validateProxyUrl(raw: string | undefined, options: { strictHttps?: boolean } = {}): ProxyUrlCheck {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value === "") return { ok: true, url: undefined };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, message: "The proxy address is not a URL. Use the Worker address, for example https://afterclass-proxy.example.workers.dev/." };
  }
  if (url.username !== "" || url.password !== "") {
    return { ok: false, message: "The proxy address has a username or password in it. Remove it; the proxy needs no credentials." };
  }
  if (url.search !== "" || value.includes("?")) return { ok: false, message: "The proxy address has a query string. Remove everything from the question mark on." };
  if (url.hash !== "" || value.includes("#")) return { ok: false, message: "The proxy address has a fragment. Remove everything from the number sign on." };
  if (url.protocol === "https:") return { ok: true, url: value };
  if (url.protocol === "http:" && options.strictHttps !== true && LOOPBACK_HOSTS.has(url.hostname)) return { ok: true, url: value };
  return {
    ok: false,
    message:
      url.protocol === "http:"
        ? "The proxy address uses http. Only https is accepted" + (options.strictHttps === true ? "." : " (http only for 127.0.0.1, localhost and [::1]).")
        : "The proxy address has to start with https://.",
  };
}

/** The build value that means "no proxy, whatever the constant says". */
export const NO_PROXY = "none";

/** The configured address: the build variable, else the constant in `product.ts`. Throws on a bad value. */
export function resolveProxyUrl(env: { VITE_PROXY_URL?: string | undefined }, ...rest: [constant?: string | undefined]): string | undefined {
  // An explicit `undefined` means "no constant" (a test, or a build with none); leaving the argument out means the one in product.ts.
  const constant = rest.length > 0 ? rest[0] : PRODUCT_PROXY_URL;
  const fromEnv = typeof env.VITE_PROXY_URL === "string" && env.VITE_PROXY_URL.trim() !== "" ? env.VITE_PROXY_URL : undefined;
  // `none` builds with no proxy even when the constant is set: the manual-step-only build, for the browser checks that need it.
  // The workflow check refuses it, so the published site can't be built this way by accident.
  if (fromEnv?.trim() === NO_PROXY) return undefined;
  const checked = validateProxyUrl(fromEnv ?? constant);
  if (!checked.ok) throw new Error(`Bad proxy address (${fromEnv !== undefined ? "VITE_PROXY_URL" : "PROXY_URL in core/src/product.ts"}): ${checked.message}`);
  return checked.url;
}

/** The origin (no path) of a configured address, for the sentence in the documents. */
export function proxyOrigin(url: string): string {
  return new URL(url).origin;
}

/** Names of the marked blocks the documents hold: `<!-- proxy:NAME -->...<!-- /proxy:NAME -->`. */
export const PROXY_BLOCK_NAMES = ["readme", "submission", "usage", "adapter", "proxy-readme"] as const;
export type ProxyBlockName = (typeof PROXY_BLOCK_NAMES)[number];

/** The text of each marked block for a state. This is the only place the documents' statements about the proxy are written. */
export function proxyBlocks(proxyUrl: string | undefined): Record<ProxyBlockName, string> {
  if (proxyUrl === undefined) {
    return {
      readme:
        "`proxy/` holds an optional fetch proxy that would fetch captures for the visitor. **It isn't\ndeployed and the published site doesn't use it.** `proxy/README.md` describes how to run it locally and how\nsomeone could deploy it. Without a proxy address the page uses the manual step for every lesson.",
      submission:
        "The proxy in `proxy/` is not deployed for this entry, and the page makes no request to it. Every lesson goes through the manual step.",
      usage:
        "The fetch proxy is in the repository and was run locally; it isn't deployed, and the submitted build has no proxy address.",
      adapter:
        "| Proxy (optional, not deployed) | `app/src/adapters/proxy.ts` | Would fetch the capture through the fetch proxy in `proxy/`. Active only in a build with `VITE_PROXY_URL` (or `PROXY_URL` in `core/src/product.ts`) set; this build has none. A failure switches that lesson to the Manual adapter and says so. |",
      "proxy-readme":
        "No proxy is deployed for the published Afterclass site, and the site doesn't use one. Nothing in `app/` calls the proxy unless a proxy address is set at build time.",
    };
  }
  const origin = proxyOrigin(proxyUrl);
  return {
    readme: `\`proxy/\` holds the fetch proxy, a Cloudflare Worker. **It is deployed at \`${origin}\` and the published site uses it:** the page asks it for the capture of a lesson, and "Recover all" works through a whole worksheet that way. When it fails for a lesson, that lesson falls back to the manual step, which stays available for every lesson. \`proxy/README.md\` says what the Worker fetches, its limit, what it caches and keeps, and how to deploy your own.`,
    submission: `The fetch proxy in \`proxy/\` is deployed at ${origin} and the published site uses it, so a recoverable lesson needs no copying by hand when the proxy answers. A lesson the proxy can't deliver falls back to the manual step, and the manual step stays available for every lesson.`,
    usage: `The fetch proxy is deployed at ${origin} and the published site uses it; the manual step is the fallback.`,
    adapter: `| Proxy (deployed) | \`app/src/adapters/proxy.ts\` | Fetches the capture through the fetch proxy at ${origin}, which the published build is configured with. A failure switches that lesson to the Manual adapter and says so. |`,
    "proxy-readme": `The published Afterclass site is built with the proxy at \`${origin}\` and uses it. The manual step is the fallback and stays available for every lesson.`,
  };
}

const BLOCK_RE = (name: string): RegExp => new RegExp(`(<!-- proxy:${name} -->)([\\s\\S]*?)(<!-- /proxy:${name} -->)`, "g");

/** Replaces the body of each marked block in `text`. A block with no markers is left alone. */
export function writeProxyBlocks(text: string, proxyUrl: string | undefined): string {
  const blocks = proxyBlocks(proxyUrl);
  let out = text;
  for (const name of PROXY_BLOCK_NAMES) out = out.replace(BLOCK_RE(name), (_m, open: string, _body: string, close: string) => `${open}\n${blocks[name]}\n${close}`);
  return out;
}

/** The bodies of the marked blocks of `text`, by name. */
export function readProxyBlocks(text: string): Partial<Record<ProxyBlockName, string[]>> {
  const out: Partial<Record<ProxyBlockName, string[]>> = {};
  for (const name of PROXY_BLOCK_NAMES) {
    const found = [...text.matchAll(BLOCK_RE(name))].map((m) => (m[2] ?? "").trim());
    if (found.length > 0) out[name] = found;
  }
  return out;
}
