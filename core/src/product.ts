/**
 * Product configuration. The name and the live address are not final: change them here and
 * nowhere else. The page title, the heading and the README are all written from these values
 * (`app/index.html` through the Vite plugin, `README.md` through `npm run build:docs`).
 */

/** The public name shown in the page and in the documentation. */
export const PRODUCT_NAME = "Afterclass";

/** One line the visitor can use to say what the product is. */
export const PRODUCT_TAGLINE = "Trinket lessons that carry on after the service ended: dead embeds brought back from the Internet Archive, when it kept a copy.";

/**
 * Where the site is published. `undefined` until the address is known; the README then says the
 * site is not published yet. Set it to the full address, for example `https://example.github.io/name/`.
 */
export const LIVE_URL: string | undefined = undefined;

/**
 * The address of the deployed fetch proxy, or `undefined` while none is deployed. This is the one
 * constant the documents follow (`core/src/proxy-config.ts`). A build can also take the address from
 * the variable `VITE_PROXY_URL`; the variable wins. Set it here after the Worker is deployed, then run
 * `npm run build:docs`.
 */
export const PROXY_URL: string | undefined = undefined;
