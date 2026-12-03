/**
 * Pieces of the standalone page that need no build tooling, so a test can import them
 * (scripts/build-standalone.ts imports Vite, which does not load in a browser-like test environment).
 */

import { ARCHIVE_IMAGE_ORIGIN, PROCESSING_STYLE_HASH } from "../app/csp";

/** The same list as FORK_SCRIPTS in app/src/runner/engine-loader.ts; a test compares them. */
export const FORK_SCRIPTS = [
  "vendor/skulpt-dist/skulpt.min.js",
  "vendor/skulpt-dist/skulpt-stdlib.js",
  "vendor/processing-sk/processing.min.js",
  "vendor/processing-sk/processing-sk-min.js",
] as const;

/** The policy of the standalone page: the Runner's policy with hashes where the Runner has 'self'. */
export function standalonePolicy(scriptHashes: readonly string[], styleHashes: readonly string[]): string {
  return [
    "default-src 'none'",
    `script-src 'unsafe-eval' ${scriptHashes.join(" ")}`,
    `style-src ${[...styleHashes, PROCESSING_STYLE_HASH].join(" ")}`,
    `img-src data: ${ARCHIVE_IMAGE_ORIGIN}`,
    "connect-src 'none'",
    "font-src data:",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

