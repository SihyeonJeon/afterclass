import type { IndexEntry } from "./types";

export interface CaptureFetchError {
  kind: "network-error" | "timeout" | "not-found" | "proxy-rejected";
  message: string;
}

export type CaptureResult =
  | { ok: true; text: string }
  | { ok: false; error: CaptureFetchError };

/**
 * Obtains the raw text of a Wayback capture for one recoverable Embed_Reference.
 * Types only: the implementations live in app/src/adapters/ (manual.ts, proxy.ts, demo.ts).
 * `bundled` reads the demonstration capture that ships with the page; it never touches the network.
 * core/ has no DOM and no network access.
 */
export interface CaptureAdapter {
  readonly kind: "manual" | "proxy" | "bundled";
  fetchCapture(entry: IndexEntry): Promise<CaptureResult>;
}
