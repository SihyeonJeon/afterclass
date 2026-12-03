/**
 * Archived image mode (Req 19). Off by default.
 *
 * While the mode is off nothing here calls the image loader, so no request goes to
 * web.archive.org or to an asset URL. While it is on, each asset the lesson uses is
 * mapped to `https://web.archive.org/web/<timestamp>im_/<asset-url>` and loaded as an image
 * before the program starts. An image that fails is named in the output and replaced by a
 * blank image so the program continues.
 *
 * The loader is injected: the Runner passes one that creates an `Image`; tests pass a mock.
 */

import type { AssetReference } from "../../../core/src/types";
import { buildAssetImageUrl } from "../../../core/src/wayback-url";

/** A transparent 1x1 GIF, used in place of an image that could not be loaded. */
export const BLANK_IMAGE_DATA_URI = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** `Image` loader: resolves with the loaded image, or rejects when it cannot be loaded. */
export type ImageLoader = (url: string) => Promise<unknown>;

export interface PreloadResult {
  /** Asset name to loaded image (or the blank replacement). */
  images: Map<string, unknown>;
  /** Names that failed to load. */
  failed: string[];
  /** The archived URLs that were requested, in order. Empty when the mode is off. */
  requested: string[];
}

function basename(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? name;
}

/**
 * The asset references a lesson uses: those whose name (or its last path part) appears in the
 * lesson source text. Best effort; an asset used through a computed name is not found.
 */
export function assetsUsedBy(code: string, refs: readonly AssetReference[]): AssetReference[] {
  const out: AssetReference[] = [];
  for (const r of refs) {
    if (r.name === "" || r.url === "") continue;
    if (code.includes(r.name) || code.includes(basename(r.name))) out.push(r);
  }
  return out;
}

/**
 * Load the archived copy of each used asset. When `mode` is false this returns at once and
 * never calls `loadImage`. `blank` is what replaces an image that failed.
 */
export async function preloadArchivedImages(
  mode: boolean,
  used: readonly AssetReference[],
  timestamp: string,
  loadImage: ImageLoader,
  blank: () => Promise<unknown>,
  onFailure: (assetName: string) => void,
): Promise<PreloadResult> {
  const result: PreloadResult = { images: new Map(), failed: [], requested: [] };
  if (!mode) return result;
  for (const ref of used) {
    let url: string;
    try {
      url = buildAssetImageUrl(timestamp, ref.url);
    } catch {
      result.failed.push(ref.name);
      onFailure(ref.name);
      result.images.set(ref.name, await blank());
      continue;
    }
    result.requested.push(url);
    try {
      result.images.set(ref.name, await loadImage(url));
    } catch {
      result.failed.push(ref.name);
      onFailure(ref.name);
      result.images.set(ref.name, await blank());
    }
  }
  return result;
}

/**
 * Value for `Sk.TurtleGraphics.assets`: a function from the name the lesson passes to the
 * loaded image, or undefined when there is none (mode off, or an asset the lesson does not
 * have). Both engines call it as `assets(name)` and accept an image object in return.
 */
export function createAssetLookup(images: ReadonlyMap<string, unknown>): (name: string) => unknown {
  return (name: string) => images.get(name) ?? images.get(basename(name));
}

/** Text shown for the mode state. */
export function modeStateText(on: boolean): string {
  return on
    ? "Archived image mode is on: the images this lesson uses are requested from web.archive.org when you run it."
    : "Archived image mode is off: no request goes to web.archive.org or to any asset address.";
}

export const MODE_ON_LABEL = "stop loading archived images";
export const MODE_OFF_LABEL = "load archived images from web.archive.org";

/**
 * Description of the control (Req 19.11). The policy allows web.archive.org images at all
 * times because a meta policy is static; the control is what stops the page from asking.
 */
export const MODE_CONTROL_DESCRIPTION =
  "Loading archived images contacts the Internet Archive from your browser. The page's security policy always allows images from web.archive.org and nothing else; the page itself sends no request there until you turn this on.";
