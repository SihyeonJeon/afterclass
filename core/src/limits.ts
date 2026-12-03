import type { TypeSegment } from "./types";

/** Maximum size of a dropped capture file in the Manual adapter: 5 MB. */
export const MANUAL_DROP_MAX_BYTES = 5 * 1024 * 1024;

/** Time allowed for the Runner's Stop control to take effect, in milliseconds. */
export const RUNNER_STOP_TIMEOUT_MS = 2000;

/** Timeout for a single CDX request, in milliseconds (CDX queries take 15-70 s). */
export const CDX_REQUEST_TIMEOUT_MS = 120_000;

/** Every Trinket type segment the app recognizes. */
export const RECOGNIZED_TYPE_SEGMENTS: readonly TypeSegment[] = [
  "python",
  "python3",
  "html",
  "glowscript",
  "blocks",
  "pygame",
  "music",
  "java",
  "R",
];

/** Timeout for one Proxy_Adapter capture request, in milliseconds. */
export const PROXY_REQUEST_TIMEOUT_MS = 60_000;
