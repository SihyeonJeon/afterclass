/**
 * Product configuration. The name and the live address are set here and
 * nowhere else. The page title, the heading and the README are all written from these values
 * (`app/index.html` through the Vite plugin, `README.md` through `npm run build:docs`).
 */

/** The public name shown in the page and in the documentation. */
export const PRODUCT_NAME = "Afterclass";

/** One line the visitor can use to say what the product is. */
export const PRODUCT_TAGLINE = "Trinket lessons that carry on after the service ended: dead embeds brought back from the Internet Archive, when it kept a copy.";

/**
 * Where the site is published. The published address. `undefined` makes the README say the
 * site is not published yet. Change it to the full address, for example `https://example.github.io/name/`.
 */
export const LIVE_URL: string | undefined = "https://sihyeonjeon.github.io/afterclass/";

/**
 * The address of the deployed fetch proxy (the maintainer's Cloudflare Worker), or `undefined` for a
 * build with no proxy. This is the one constant the documents follow (`core/src/proxy-config.ts`). A
 * build can also take the address from the variable `VITE_PROXY_URL`; the variable wins, and the
 * workflow stops when it differs from this constant. After a change here, run `npm run build:docs`.
 */
export const PROXY_URL: string | undefined = "https://afterclass-proxy.ops-a0b.workers.dev";
