/**
 * The same lesson on both Python engines, side by side (Req 60.5). Each column loads the lesson's
 * fragment in its own sandboxed runner page, one forced to stock Skulpt 1.2.0 and one to Trinket's
 * fork 0.11.1.34 (the runner's `?engine=` switch), starts it, and writes what that runner reports.
 * Nothing is predicted: each line is the runner's own state and detail.
 */
import { ENGINE_LABEL, type EngineKind } from "../../../core/src/fidelity";
import { createRunnerHost, type RunnerHost } from "../runner/host";
import type { RunnerState } from "../runner/messages";

export interface EngineCompareOptions {
  mount: HTMLElement;
  fragment: string;
  runnerUrl: string;
  /** The engine the page chose for this lesson, named in its column. */
  chosen: EngineKind;
  lessonId: string;
}

export interface EngineCompare {
  /** The last state each column reported. */
  states(): Record<EngineKind, { state: RunnerState | "waiting"; detail: string }>;
  destroy(): void;
}

export function mountEngineCompare(options: EngineCompareOptions): EngineCompare {
  const doc = options.mount.ownerDocument;
  options.mount.replaceChildren();
  const root = doc.createElement("div");
  root.className = "engine-compare";
  const heading = doc.createElement("h3");
  heading.textContent = `Lesson ${options.lessonId} on both engines`;
  const note = doc.createElement("p");
  note.className = "hint";
  note.textContent = "The same lesson runs once on each engine. Each line under a name is what that engine reported.";
  const columns = doc.createElement("div");
  columns.className = "engine-columns";
  root.append(heading, note, columns);
  options.mount.append(root);

  const hosts: RunnerHost[] = [];
  const seen: Record<EngineKind, { state: RunnerState | "waiting"; detail: string }> = {
    stock: { state: "waiting", detail: "" },
    fork: { state: "waiting", detail: "" },
  };
  for (const kind of ["stock", "fork"] as const) {
    const col = doc.createElement("section");
    col.className = "engine-column";
    col.dataset.engine = kind;
    const h = doc.createElement("h4");
    h.textContent = ENGINE_LABEL[kind] + (kind === options.chosen ? " (the engine this page chose for the lesson)" : "");
    const status = doc.createElement("p");
    status.setAttribute("role", "status");
    status.className = "engine-status";
    status.textContent = "Starting.";
    // The outcome line sits right under the status: the error message, or what the program printed.
    const outcome = doc.createElement("p");
    outcome.className = "engine-outcome";
    outcome.textContent = "Waiting for the result.";
    const slot = doc.createElement("div");
    slot.className = "runner-mount frame engine-slot";
    slot.dataset.state = "dead";
    col.append(h, status, outcome, slot);
    columns.append(col);
    const host = createRunnerHost({
      container: slot,
      runnerUrl: `${options.runnerUrl}?engine=${kind}`,
      title: `Lesson ${options.lessonId} on ${ENGINE_LABEL[kind]}`,
      onState: (state, detail, text) => {
        seen[kind] = { state, detail: detail ?? "" };
        status.dataset.state = state;
        status.textContent = `${state}${detail !== undefined && detail !== "" ? `: ${detail}` : ""}`;
        outcome.dataset.state = state;
        if (state === "finished") outcome.textContent = text !== undefined && text !== "" ? `Printed: ${text}` : "Printed nothing.";
        else if (state === "error") outcome.textContent = text !== undefined && text !== "" ? `Error: ${text}` : "The run stopped with an error.";
        else if (state === "running") outcome.textContent = "Running.";
        if (state === "loaded") {
          slot.dataset.state = "lit";
          host.run();
        }
      },
    });
    hosts.push(host);
    host.load(options.fragment);
  }
  return {
    states: () => ({ ...seen }),
    destroy() {
      for (const h of hosts) h.destroy();
      root.remove();
    },
  };
}
