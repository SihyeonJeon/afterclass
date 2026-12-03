/**
 * Wayback capture URL building and validation.
 *
 * Single source of truth shared by the proxy allow-list and the UI.
 * Pure string handling: no DOM, no network. Validation matches the raw
 * string against one exact shape instead of normalising it with `URL`,
 * so nothing that a parser would "fix up" (dot segments, backslashes,
 * default ports, mixed-case hosts, userinfo) can slip through.
 */

export type ValidateResult = { ok: true } | { ok: false; reason: string };

const WAYBACK_PREFIX = 'https://web.archive.org/web/';
const ORIGINAL_PREFIX = 'https://trinket.io/embed/';
const TIMESTAMP_RE = /^\d{14}$/;
/** Upper bound on total URL length; real embed URLs are far shorter. */
const MAX_URL_LENGTH = 2048;
/** Characters permitted after `https://trinket.io/embed/` (RFC 3986 URL characters, no whitespace, backslash, quotes or controls). */
const TAIL_RE = /^[A-Za-z0-9\-._~!$&'()*+,;=:@%/?#[\]]+$/;
const CAPTURE_RE = /^https:\/\/web\.archive\.org\/web\/(\d{14})id_\/(https:\/\/trinket\.io\/embed\/.+)$/;

function hasDotSegment(tail: string): boolean {
  const end = tail.search(/[?#]/);
  const path = end === -1 ? tail : tail.slice(0, end);
  return path.split('/').some((seg) => {
    const s = seg.toLowerCase().replace(/%2e/g, '.');
    return s === '.' || s === '..';
  });
}

function checkOriginal(originalUrl: string): ValidateResult {
  if (!originalUrl.startsWith(ORIGINAL_PREFIX)) {
    return { ok: false, reason: 'original URL must start with https://trinket.io/embed/' };
  }
  const tail = originalUrl.slice(ORIGINAL_PREFIX.length);
  if (tail.length === 0) return { ok: false, reason: 'original URL has nothing after /embed/' };
  if (!TAIL_RE.test(tail)) return { ok: false, reason: 'original URL contains disallowed characters' };
  if (hasDotSegment(tail)) return { ok: false, reason: 'original URL contains a dot path segment' };
  return { ok: true };
}

/** Validate a capture URL. Never throws. */
export function validate(url: string): ValidateResult {
  try {
    if (typeof url !== 'string') return { ok: false, reason: 'not a string' };
    if (url.length > MAX_URL_LENGTH) return { ok: false, reason: 'URL too long' };
    if (!url.startsWith(WAYBACK_PREFIX)) {
      return { ok: false, reason: 'must be https://web.archive.org/web/... (no userinfo, no port, exact host)' };
    }
    const m = CAPTURE_RE.exec(url);
    if (!m || m[2] === undefined) {
      return { ok: false, reason: 'path must be /web/<14 digits>id_/https://trinket.io/embed/...' };
    }
    return checkOriginal(m[2]);
  } catch {
    return { ok: false, reason: 'unexpected validation failure' };
  }
}

/**
 * Build `https://web.archive.org/web/<timestamp>id_/<originalUrl>`.
 * Throws a RangeError if the inputs would not produce a URL that `validate` accepts.
 */
export function build(timestamp: string, originalUrl: string): string {
  if (typeof timestamp !== 'string' || !TIMESTAMP_RE.test(timestamp)) {
    throw new RangeError('timestamp must be exactly 14 digits');
  }
  const url = `${WAYBACK_PREFIX}${timestamp}id_/${originalUrl}`;
  const result = validate(url);
  if (!result.ok) throw new RangeError(`invalid original URL: ${result.reason}`);
  return url;
}

/**
 * Build `https://web.archive.org/web/<timestamp>im_/<assetUrl>`, the Internet Archive's image
 * capture of an asset URL (Req 19.6). The asset URL is used exactly as given; it ends up in
 * the path of a web.archive.org URL and is requested only by an `<img>` after the visitor opts
 * in. Throws a RangeError when the timestamp is not exactly 14 digits.
 */
export function buildAssetImageUrl(timestamp: string, assetUrl: string): string {
  if (typeof timestamp !== 'string' || !TIMESTAMP_RE.test(timestamp)) {
    throw new RangeError('timestamp must be exactly 14 digits');
  }
  return `${WAYBACK_PREFIX}${timestamp}im_/${assetUrl}`;
}

/**
 * Build `https://web.archive.org/web/2im_/<assetUrl>`. The timestamp `2` makes the archive
 * redirect to its latest capture of the asset (Req 32.1). The asset URL is used as given.
 */
export function buildLatestAssetImageUrl(assetUrl: string): string {
  return `${WAYBACK_PREFIX}${LATEST_TIMESTAMP}im_/${assetUrl}`;
}

/** Timestamp the archive resolves to its latest capture. */
export const LATEST_TIMESTAMP = '2';

/** Origin the Runner may load archived images from, and nothing else (Req 19.10). */
export const ARCHIVED_IMAGE_ORIGIN = 'https://web.archive.org';
