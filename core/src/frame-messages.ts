/**
 * Messages between `html-runner.html` and the lesson frame (`lesson-frame.html`), Req 49.5. Pure.
 *
 * Both sides sit in sandboxed frames with opaque origins, so `event.origin` is the text "null" and
 * proves nothing. Each side accepts a message only when `event.source` is the window it expects and
 * the shape below is exact.
 */
import { FRAME_PROTOCOL, FRAME_PROTOCOL_VERSION } from "./html-lesson";

/** Largest page the frame accepts, in characters. A lesson over the 1 MiB runner limit never gets here. */
export const MAX_FRAME_PAGE_LENGTH = 8 * 1024 * 1024;
export const MAX_FRAME_POLICY_LENGTH = 16 * 1024;

export type ToFrame = { protocol: typeof FRAME_PROTOCOL; version: typeof FRAME_PROTOCOL_VERSION; type: "show"; csp: string; html: string };

export type FrameState = "ready" | "shown" | "refused";

export type FromFrame =
  | { protocol: typeof FRAME_PROTOCOL; version: typeof FRAME_PROTOCOL_VERSION; type: "frame-status"; state: FrameState }
  | { protocol: typeof FRAME_PROTOCOL; version: typeof FRAME_PROTOCOL_VERSION; type: "page-link"; name: string }
  | { protocol: typeof FRAME_PROTOCOL; version: typeof FRAME_PROTOCOL_VERSION; type: "link-out"; url: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function makeShow(csp: string, html: string): ToFrame {
  return { protocol: FRAME_PROTOCOL, version: FRAME_PROTOCOL_VERSION, type: "show", csp, html };
}

export function makeFrameStatus(state: FrameState): FromFrame {
  return { protocol: FRAME_PROTOCOL, version: FRAME_PROTOCOL_VERSION, type: "frame-status", state };
}

/** The command, or null for anything that is not exactly one. Never throws. */
export function parseToFrame(data: unknown): ToFrame | null {
  try {
    if (!isRecord(data) || data["protocol"] !== FRAME_PROTOCOL || data["version"] !== FRAME_PROTOCOL_VERSION) return null;
    if (data["type"] !== "show") return null;
    const csp = data["csp"];
    const html = data["html"];
    if (typeof csp !== "string" || typeof html !== "string") return null;
    if (csp.length > MAX_FRAME_POLICY_LENGTH || html.length > MAX_FRAME_PAGE_LENGTH) return null;
    return makeShow(csp, html);
  } catch {
    return null;
  }
}

/** The message from the frame, or null for anything that is not exactly one. Never throws. */
export function parseFromFrame(data: unknown): FromFrame | null {
  try {
    if (!isRecord(data) || data["protocol"] !== FRAME_PROTOCOL || data["version"] !== FRAME_PROTOCOL_VERSION) return null;
    const type = data["type"];
    if (type === "frame-status") {
      const state = data["state"];
      return state === "ready" || state === "shown" || state === "refused" ? makeFrameStatus(state) : null;
    }
    if (type === "page-link") {
      const name = data["name"];
      return typeof name === "string" && name.length <= 500 ? { protocol: FRAME_PROTOCOL, version: FRAME_PROTOCOL_VERSION, type, name } : null;
    }
    if (type === "link-out") {
      const url = data["url"];
      return typeof url === "string" && url.length <= 2000 ? { protocol: FRAME_PROTOCOL, version: FRAME_PROTOCOL_VERSION, type, url } : null;
    }
    return null;
  } catch {
    return null;
  }
}
