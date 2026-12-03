/**
 * Host side of the runner: creates the sandboxed iframe and talks to it with
 * postMessage. The sandbox is `allow-scripts` only. Without `allow-same-origin`
 * the frame has an opaque origin, so its messages carry the origin "null".
 * Origin cannot identify the sender, so the host checks
 * `event.source === iframe.contentWindow` and then the message shape.
 *
 * The Wayback link inside the runner is also printed as text, because a frame
 * without allow-popups cannot open a new tab. That is accepted: adding
 * allow-popups would let lesson code open windows, and the design allows
 * allow-scripts only.
 */

import { parseRunnerStatus, type RunnerState } from "./messages";
import { createRunnerController, type RunnerController } from "./host-controller";

export interface RunnerHostOptions {
  /** Where the iframe is placed. */
  container: HTMLElement;
  /** Accessible name of the iframe. */
  title?: string;
  /** Relative URL of the runner page. Resolved against the document, so it works under a sub-path. */
  runnerUrl?: string;
  /** `outcome` comes with "finished" and "error" from the Python runner: what was printed, or the error line. */
  onState(state: RunnerState, detail?: string, outcome?: string): void;
}

export interface RunnerHost {
  /** Shows the lesson. `fragment` is the Fragment_Codec output (with or without the leading "#"). */
  load(fragment: string): void;
  run(): void;
  stop(): void;
  /** Sets the emulated Yaw in the runner's Sense HAT controls. */
  tilt(yaw: number): void;
  isRunning(): boolean;
  destroy(): void;
}

export const RUNNER_SANDBOX = "allow-scripts";

export function createRunnerFrame(title: string, runnerUrl: string): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  // Set before src so the sandbox applies to the first navigation.
  iframe.setAttribute("sandbox", RUNNER_SANDBOX);
  iframe.title = title;
  iframe.setAttribute("src", runnerUrl);
  return iframe;
}

export function createRunnerHost(opts: RunnerHostOptions): RunnerHost {
  const title = opts.title ?? "Lesson runner (archived copy)";
  const runnerUrl = opts.runnerUrl ?? "runner.html";
  let iframe = createRunnerFrame(title, runnerUrl);
  opts.container.append(iframe);

  const controller: RunnerController = createRunnerController({
    frame: {
      post(command) {
        // The target origin must be "*": an opaque-origin frame has no origin to name.
        // The message holds only the lesson the visitor asked to see.
        iframe.contentWindow?.postMessage(command, "*");
      },
      reload() {
        // Replacing the element tears the old browsing context down even while a
        // synchronous script is busy, and old messages can no longer match the source.
        const fresh = createRunnerFrame(title, runnerUrl);
        iframe.replaceWith(fresh);
        iframe = fresh;
      },
    },
    onState: opts.onState,
  });

  function onMessage(event: MessageEvent): void {
    if (event.source === null || event.source !== iframe.contentWindow) return;
    if (event.origin !== "null") return;
    const status = parseRunnerStatus(event.data);
    if (status === null) return;
    controller.handleStatus(status);
  }
  window.addEventListener("message", onMessage);

  return {
    load: (fragment) => controller.load(fragment.startsWith("#") ? fragment : `#${fragment}`),
    run: () => controller.run(),
    stop: () => controller.stop(),
    tilt: (yaw) => controller.tilt(yaw),
    isRunning: () => controller.isRunning(),
    destroy() {
      window.removeEventListener("message", onMessage);
      controller.dispose();
      iframe.remove();
    },
  };
}
