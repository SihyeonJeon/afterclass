/**
 * Pure state machine for the host side of the runner iframe. No DOM access: the
 * frame and the timers are injected, so it can be unit tested with fake timers.
 *
 * Stop is two steps. A cooperative `stop` message is sent first. A busy
 * synchronous Skulpt loop never reads it, so after STOP_RELOAD_DELAY_MS the frame
 * is replaced, which the browser tears down regardless of what the script is
 * doing. "stopped" is reported when the cooperative stop is confirmed, when the
 * fresh frame says "ready", or at STOP_REPORT_DEADLINE_MS at the latest, so it is
 * always reported inside RUNNER_STOP_TIMEOUT_MS.
 */

import { RUNNER_STOP_TIMEOUT_MS } from "../../../core/src/limits";
import { makeCommand, type HostCommand, type RunnerState, type RunnerStatus } from "./messages";

/** Delay before the guaranteed reload when the cooperative stop was not confirmed. */
export const STOP_RELOAD_DELAY_MS = Math.floor(RUNNER_STOP_TIMEOUT_MS / 4);
/** Latest moment "stopped" is reported, measured from the Stop request. */
export const STOP_REPORT_DEADLINE_MS = Math.floor(RUNNER_STOP_TIMEOUT_MS * 0.9);

export interface FrameHandle {
  post(command: HostCommand): void;
  /** Replace the frame with a fresh one. The new document announces itself with "ready". */
  reload(): void;
}

export interface Scheduler {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface ControllerOptions {
  frame: FrameHandle;
  scheduler?: Scheduler;
  onState(state: RunnerState, detail?: string, outcome?: string): void;
}

export interface RunnerController {
  load(fragment: string): void;
  run(): void;
  stop(): void;
  /** Sets the emulated Yaw of the Sense HAT controls (whole degrees, 0 to 359). */
  tilt(yaw: number): void;
  /** Feed a status that already passed source and shape validation. */
  handleStatus(status: RunnerStatus): void;
  isRunning(): boolean;
  dispose(): void;
}

const defaultScheduler: Scheduler = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function createRunnerController(opts: ControllerOptions): RunnerController {
  const { frame, onState } = opts;
  const sched = opts.scheduler ?? defaultScheduler;

  let awaitingReady = true;
  let lastFragment: string | null = null;
  let running = false;
  let stopping = false;
  let swallowLoaded = false;
  let reloadTimer: unknown = null;
  let deadlineTimer: unknown = null;
  let disposed = false;

  function clearStopTimers(): void {
    if (reloadTimer !== null) sched.clear(reloadTimer);
    if (deadlineTimer !== null) sched.clear(deadlineTimer);
    reloadTimer = null;
    deadlineTimer = null;
  }

  function finishStop(state: RunnerState, detail?: string): void {
    clearStopTimers();
    stopping = false;
    running = false;
    onState(state, detail);
  }

  function sendLesson(): void {
    if (lastFragment !== null) frame.post(makeCommand("load", lastFragment));
  }

  return {
    load(fragment) {
      if (disposed) return;
      lastFragment = fragment;
      if (!awaitingReady) sendLesson();
    },

    run() {
      if (disposed || awaitingReady || stopping) return;
      frame.post(makeCommand("run"));
    },

    tilt(yaw) {
      if (disposed || awaitingReady) return;
      frame.post(makeCommand("tilt", yaw));
    },

    stop() {
      if (disposed || !running || stopping) return;
      stopping = true;
      frame.post(makeCommand("stop"));
      reloadTimer = sched.set(() => {
        reloadTimer = null;
        if (!stopping) return;
        awaitingReady = true;
        swallowLoaded = true;
        frame.reload();
      }, STOP_RELOAD_DELAY_MS);
      deadlineTimer = sched.set(() => {
        deadlineTimer = null;
        if (stopping) finishStop("stopped");
      }, STOP_REPORT_DEADLINE_MS);
    },

    handleStatus(status) {
      if (disposed) return;
      if (awaitingReady) {
        // Only the fresh document's "ready" counts; anything else is stale.
        if (status.state !== "ready") return;
        awaitingReady = false;
        running = false;
        sendLesson();
        if (stopping) finishStop("stopped");
        else onState("ready", status.detail);
        return;
      }
      if (status.state === "loaded" && swallowLoaded) {
        // The lesson was reloaded after Stop; the visitor already saw "stopped".
        swallowLoaded = false;
        return;
      }
      if (status.state === "running") {
        running = true;
      } else if (status.state === "finished" || status.state === "stopped" || status.state === "error") {
        if (stopping) {
          finishStop(status.state, status.detail);
          return;
        }
        running = false;
      } else if (status.state !== "ready") {
        running = false;
      }
      if (status.outcome !== undefined) onState(status.state, status.detail, status.outcome);
      else onState(status.state, status.detail);
    },

    isRunning() {
      return running;
    },

    dispose() {
      disposed = true;
      clearStopTimers();
    },
  };
}
