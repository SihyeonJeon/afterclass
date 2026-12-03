/**
 * postMessage protocol between the host page and the sandboxed runner page.
 * Pure and DOM-free so the validators can be unit tested.
 *
 * The runner iframe is sandboxed without allow-same-origin, so its origin is
 * opaque and `event.origin` is the string "null" for its own messages. The
 * runner therefore cannot compare the host's origin to a known value; it checks
 * `event.source === window.parent` (done in runner-main.ts) and the shape here.
 * The host does the same in the other direction (`event.source ===
 * iframe.contentWindow`), because messages from an opaque-origin frame carry
 * the origin "null".
 */

export const PROTOCOL = "afterclass-runner";
export const PROTOCOL_VERSION = 1;

/** Upper bound on a `load` fragment (1 MiB), well above FRAGMENT_LENGTH_LIMIT, so a lesson too long for a link still runs here. */
export const MAX_MESSAGE_FRAGMENT_LENGTH = 1024 * 1024;

/** Host to runner. */
export type HostCommand =
  | { protocol: typeof PROTOCOL; version: typeof PROTOCOL_VERSION; type: "run" }
  | { protocol: typeof PROTOCOL; version: typeof PROTOCOL_VERSION; type: "stop" }
  | { protocol: typeof PROTOCOL; version: typeof PROTOCOL_VERSION; type: "load"; fragment: string }
  /** Sets the emulated Yaw field of the Sense HAT controls, as if the visitor typed it (whole degrees, 0 to 359). */
  | { protocol: typeof PROTOCOL; version: typeof PROTOCOL_VERSION; type: "tilt"; yaw: number };

export type RunnerState =
  | "ready"
  | "loaded"
  | "damaged"
  | "running"
  | "finished"
  | "stopped"
  | "error";

export const RUNNER_STATES: readonly RunnerState[] = [
  "ready",
  "loaded",
  "damaged",
  "running",
  "finished",
  "stopped",
  "error",
];

/** Runner to host. */
export interface RunnerStatus {
  protocol: typeof PROTOCOL;
  version: typeof PROTOCOL_VERSION;
  type: "status";
  state: RunnerState;
  /** Short plain text, for example the error line. Optional. */
  detail?: string;
  /** With "finished" and "error": what the program printed, or the error line. Text only, cut to 500 characters. */
  outcome?: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Returns the command, or null for anything that is not exactly a valid command. Never throws. */
export function parseHostCommand(data: unknown): HostCommand | null {
  try {
    if (!isRecord(data)) return null;
    if (data["protocol"] !== PROTOCOL || data["version"] !== PROTOCOL_VERSION) return null;
    const type = data["type"];
    if (type === "run" || type === "stop") {
      return { protocol: PROTOCOL, version: PROTOCOL_VERSION, type };
    }
    if (type === "load") {
      const fragment = data["fragment"];
      if (typeof fragment !== "string" || fragment.length > MAX_MESSAGE_FRAGMENT_LENGTH) return null;
      return { protocol: PROTOCOL, version: PROTOCOL_VERSION, type, fragment };
    }
    if (type === "tilt") {
      const yaw = data["yaw"];
      if (typeof yaw !== "number" || !Number.isInteger(yaw) || yaw < 0 || yaw > 359) return null;
      return { protocol: PROTOCOL, version: PROTOCOL_VERSION, type, yaw };
    }
    return null;
  } catch {
    return null;
  }
}

/** Returns the status message, or null for anything that is not exactly a valid status. Never throws. */
export function parseRunnerStatus(data: unknown): RunnerStatus | null {
  try {
    if (!isRecord(data)) return null;
    if (data["protocol"] !== PROTOCOL || data["version"] !== PROTOCOL_VERSION) return null;
    if (data["type"] !== "status") return null;
    const state = data["state"];
    if (typeof state !== "string" || !RUNNER_STATES.includes(state as RunnerState)) return null;
    const detail = data["detail"];
    if (detail !== undefined && typeof detail !== "string") return null;
    const out: RunnerStatus = {
      protocol: PROTOCOL,
      version: PROTOCOL_VERSION,
      type: "status",
      state: state as RunnerState,
    };
    if (detail !== undefined) out.detail = detail.slice(0, 500);
    const outcome = data["outcome"];
    if (outcome !== undefined && typeof outcome !== "string") return null;
    if (outcome !== undefined) out.outcome = outcome.slice(0, 500);
    return out;
  } catch {
    return null;
  }
}

export function makeStatus(state: RunnerState, detail?: string, outcome?: string): RunnerStatus {
  const s: RunnerStatus = { protocol: PROTOCOL, version: PROTOCOL_VERSION, type: "status", state };
  if (detail !== undefined) s.detail = detail;
  if (outcome !== undefined) s.outcome = outcome;
  return s;
}

export function makeCommand(type: "run" | "stop"): HostCommand;
export function makeCommand(type: "load", fragment: string): HostCommand;
export function makeCommand(type: "tilt", yaw: number): HostCommand;
export function makeCommand(type: "run" | "stop" | "load" | "tilt", arg?: string | number): HostCommand {
  if (type === "tilt") return { protocol: PROTOCOL, version: PROTOCOL_VERSION, type, yaw: typeof arg === "number" ? arg : 0 };
  if (type === "load") {
    return { protocol: PROTOCOL, version: PROTOCOL_VERSION, type, fragment: typeof arg === "string" ? arg : "" };
  }
  return { protocol: PROTOCOL, version: PROTOCOL_VERSION, type };
}
