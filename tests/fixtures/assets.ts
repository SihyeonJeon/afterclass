/**
 * Asset addresses for fixtures, in the shape and length real captures use (Req 28.6):
 * `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/<hex>-<hex>.png`, 133 characters.
 * The identifiers are made up (a byte repeated), so they name no real file. Nothing is requested
 * from them: the browser checks answer every web.archive.org request themselves.
 */
export function fixtureAssetUrl(n: number, extension = "png"): string {
  const byte = (n & 255).toString(16).padStart(2, "0");
  const other = ((n * 7 + 3) & 255).toString(16).padStart(2, "0");
  return `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${byte.repeat(16)}-${other.repeat(16)}.${extension}`;
}

/** Part of an address that must never appear as a request of its own. */
export const FIXTURE_ASSET_HOST = "trinket-user-assets.trinket.io";
