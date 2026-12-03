/**
 * The demonstration (Req 30.1-30.4): one click takes a dead embed address written for this project
 * through the same stages as a real embed, using only files that ship with the page: the address is
 * parsed by the real parser, looked up in a bundled one-entry index, its capture page is read through
 * a bundled Capture_Adapter, the lesson is extracted by the real extractor and run in the real Runner,
 * and the real replacement panel builds the link. It never reads or writes the real index or the
 * batch of the visitor's own embeds.
 */

import { DEMO_EMBED_ADDRESS, DEMO_NOTICE } from "../../../core/src/demo";
import { resolveReferences } from "../../../core/src/index-lookup";
import { parseReferences } from "../../../core/src/parse-refs";
import { createDemoCaptureAdapter, createDemoIndexSource } from "../adapters/demo";
import { createBatchState } from "./batch-state";
import { createLessonWorkspace } from "./lesson";
import { announce } from "./live-region";
import { createStageList, type StageList } from "./stages";

export const DEMO_BUTTON_LABEL = "Watch a demonstration";

export const DEMO_STAGES = [
  { id: "parse", label: "Read the dead embed address" },
  { id: "lookup", label: "Look it up in the bundled demo index" },
  { id: "capture", label: "Read the capture page" },
  { id: "extract", label: "Extract the lesson from the capture" },
  { id: "run", label: "Run the lesson on this page" },
  { id: "link", label: "Build the replacement link" },
] as const;

export interface DemoMounts {
  /** Where the button and its note go. */
  startMount: HTMLElement;
  /** Shown when the demonstration starts. */
  section: HTMLElement;
  stagesMount: HTMLElement;
  panelMount: HTMLElement;
  /** The dead frame at the top; the lesson comes back in it (Req 36). */
  frame: HTMLElement;
  slot: HTMLElement;
  /** The first screen; gets `data-demo="on"` while the demonstration is shown. */
  firstScreen?: HTMLElement | null;
}

export interface DemoHandle {
  start(): Promise<void>;
  stages: StageList;
}

export function mountDemo(mounts: DemoMounts): DemoHandle {
  const doc = mounts.startMount.ownerDocument;
  const stages = createStageList(doc, DEMO_STAGES);
  mounts.stagesMount.append(stages.element);

  const notice = doc.createElement("p");
  notice.className = "demo-notice";
  notice.textContent = DEMO_NOTICE;
  mounts.section.insertBefore(notice, mounts.stagesMount);

  const state = createBatchState();
  const workspace = createLessonWorkspace({
    mount: mounts.panelMount,
    state,
    proxy: createDemoCaptureAdapter(),
    demo: {
      frame: mounts.frame,
      slot: mounts.slot,
      onStage(id, s, detail) {
        stages.set(id, s, detail);
        if (id === "link" && s === "done") announce("Demonstration finished: the drawing ran and the replacement link is ready.");
        else if (s === "failed") announce(`Demonstration stopped at: ${DEMO_STAGES.find((x) => x.id === id)?.label ?? id}. ${detail ?? ""}`);
      },
    },
  });

  const button = doc.createElement("button");
  button.type = "button";
  button.id = "demo-start";
  button.className = "primary";
  button.textContent = DEMO_BUTTON_LABEL;
  button.setAttribute("aria-describedby", "demo-start-note");
  const note = doc.createElement("p");
  note.id = "demo-start-note";
  note.className = "hint";
  note.textContent =
    "Needs no network. It runs a lesson written for this project, labelled as such, through the same steps a real embed goes through. Your own embeds are the main use of this page: paste them on the left.";
  mounts.startMount.append(button, note);

  async function start(): Promise<void> {
    button.disabled = true;
    workspace.reset();
    stages.reset();
    mounts.section.hidden = false;
    doc.getElementById("empty-state")?.setAttribute("hidden", "");
    // The frame goes back to dead and is lit again when the Runner has the lesson (Req 36.3).
    mounts.frame.dataset.state = "dead";
    mounts.firstScreen?.setAttribute("data-demo", "on");
    const smooth = !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    mounts.frame.scrollIntoView?.({ behavior: smooth ? "smooth" : "auto", block: "start" });

    stages.set("parse", "working");
    const refs = parseReferences(DEMO_EMBED_ADDRESS);
    const ref = refs[0];
    if (ref === undefined) {
      stages.set("parse", "failed", "No embed was found in the demonstration address.");
      button.disabled = false;
      return;
    }
    stages.set("parse", "done", `Type ${ref.typeSegment}, ID ${ref.trinketId}, from ${DEMO_EMBED_ADDRESS}.`);

    stages.set("lookup", "working");
    const [result] = await resolveReferences(refs, createDemoIndexSource());
    if (result === undefined || result.status !== "recoverable" || result.entry === undefined) {
      stages.set("lookup", "failed", "The bundled demo index did not answer. Reload the page and try again.");
      announce("The demonstration could not start: the bundled demo index did not answer.");
      button.disabled = false;
      return;
    }
    stages.set("lookup", "done", "Found in the bundled demo index. This index is not the real one and the capture is not from the archive.");
    state.reset([result]);
    workspace.select(result);
    button.disabled = false;
    button.textContent = "Watch it again";
  }

  button.addEventListener("click", () => void start());
  return { start, stages };
}
