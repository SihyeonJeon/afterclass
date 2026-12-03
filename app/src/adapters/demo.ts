/**
 * Sources for the demonstration (Req 30.1): a bundled index of one made-up ID and a Capture_Adapter
 * that reads the bundled demonstration capture. Both read files served next to the page
 * (`demo/`); neither sends a request to any other origin, and neither reads the real index.
 */

import type { CaptureAdapter, CaptureResult } from "../../../core/src/adapter";
import { DEMO_ID } from "../../../core/src/demo";
import type { IndexSource } from "../../../core/src/index-lookup";
import { createIndexSource, type FetchLike } from "./index-source";

export function createDemoIndexSource(options: { fetch?: FetchLike; baseUrl?: string } = {}): IndexSource {
  return createIndexSource({ ...options, indexPath: "demo/index" });
}

export interface DemoCaptureOptions {
  fetch?: (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
  baseUrl?: string;
}

export function createDemoCaptureAdapter(options: DemoCaptureOptions = {}): CaptureAdapter {
  const doFetch = options.fetch ?? ((url: string) => globalThis.fetch(url));
  return {
    kind: "bundled",
    async fetchCapture(entry): Promise<CaptureResult> {
      if (entry.trinketId !== DEMO_ID) {
        return { ok: false, error: { kind: "not-found", message: "The bundled capture holds only the demonstration lesson." } };
      }
      try {
        const base = options.baseUrl ?? (typeof document !== "undefined" ? document.baseURI : globalThis.location?.href);
        const res = await doFetch(new URL("demo/capture.html", base).href);
        if (!res.ok) return { ok: false, error: { kind: "not-found", message: `The bundled capture answered HTTP ${res.status}.` } };
        return { ok: true, text: await res.text() };
      } catch (e) {
        return { ok: false, error: { kind: "network-error", message: e instanceof Error ? e.message : "The bundled capture could not be read." } };
      }
    },
  };
}
