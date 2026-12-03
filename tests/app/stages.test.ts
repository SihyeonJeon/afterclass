// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { MANUAL_STAGE_WORDS, createStageList } from "../../app/src/ui/stages";

const items = [
  { id: "a", label: "First" },
  { id: "b", label: "Second" },
];

describe("stage list (Req 30.3, 30.5)", () => {
  it("starts with every step waiting and writes the state as a word", () => {
    const list = createStageList(document, items);
    expect(list.element.tagName).toBe("OL");
    expect([...list.element.querySelectorAll(".stage-state")].map((e) => e.textContent)).toEqual(["waiting", "waiting"]);
  });

  it("changes one step and leaves the others", () => {
    const list = createStageList(document, items);
    list.set("a", "done", "found it");
    list.set("b", "failed", "no luck");
    expect(list.views()).toEqual([
      { id: "a", label: "First", state: "done", detail: "found it" },
      { id: "b", label: "Second", state: "failed", detail: "no luck" },
    ]);
    const li = list.element.querySelector('[data-stage="a"]') as HTMLElement;
    expect(li.dataset.state).toBe("done");
    expect(li.textContent).toContain("done");
    expect(li.textContent).toContain("found it");
  });

  it("ignores an unknown step and can be reset", () => {
    const list = createStageList(document, items);
    list.set("zzz", "done");
    list.set("a", "working");
    list.reset();
    expect(list.views().every((v) => v.state === "waiting" && v.detail === "")).toBe(true);
  });

  it("uses the visitor's words for manual steps", () => {
    const list = createStageList(document, items, { words: MANUAL_STAGE_WORDS });
    expect([...list.element.querySelectorAll(".stage-state")].map((e) => e.textContent)).toEqual(["to do", "to do"]);
  });

  it("puts text in with textContent only", () => {
    const list = createStageList(document, items);
    list.set("a", "done", "<img src=x onerror=alert(1)>");
    expect(list.element.querySelector("img")).toBeNull();
  });
});
