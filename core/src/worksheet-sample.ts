/**
 * The first-run worksheet (Req 59): the addresses of 14 embeds that the Raspberry Pi Foundation's
 * public Sense HAT guides used, and their attribution. Nothing else from those guides is here: no
 * lesson text, no titles, no prose. The lessons are fetched through the proxy when the visitor
 * presses the button.
 *
 * The guides are licensed CC BY-SA 4.0 by the Raspberry Pi Foundation (the licence file of each
 * source repository, read 2026-12-03). The embeds are all type `python`.
 */

/** The 14 embed IDs. The random-sparkles lesson is first: it fills the LED matrix by itself. */
export const WORKSHEET_SAMPLE_IDS: readonly string[] = [
  "5cab63c3da",
  "744a00dba6",
  "5eae2e7b33",
  "cd6cd1ec54",
  "17a33cb9e7",
  "72b218f5b5",
  "78c2595904",
  "89715091e4",
  "a588ddedcf",
  "bafa42501a",
  "c2009c972b",
  "c77e0ee071",
  "cc22393986",
  "d6ccea808e",
];

/** The lesson of the sample that reads the board's orientation and lights one pixel by Yaw. */
export const ORIENTATION_SAMPLE_ID = "cd6cd1ec54";

/**
 * A lesson of the sample that stops on stock Skulpt 1.2.0 and finishes on Trinket's fork 0.11.1.34
 * (`npm run audit:lesson`, headless Chromium, 4 December 2026: a TypeError on one engine, a normal end
 * on the other). The page runs it on both engines side by side and reports what each one did.
 */
export const COMPARE_SAMPLE_ID = "89715091e4";

export const WORKSHEET_ATTRIBUTION = {
  author: "Raspberry Pi Foundation",
  licence: "CC BY-SA 4.0",
  licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  sources: [
    "https://github.com/raspberrypilearning/sense-hat-random-sparkles",
    "https://github.com/raspberrypilearning/astro-pi-guide",
  ],
} as const;

export function worksheetSampleAddress(id: string): string {
  return `https://trinket.io/embed/python/${id}`;
}

/**
 * A Markdown page that holds only the 14 embeds as iframes under one attribution line. It is what
 * the page pastes into its own lookup, so the rewritten worksheet is a real rewrite of a page.
 */
export function worksheetSampleDocument(): string {
  const a = WORKSHEET_ATTRIBUTION;
  const head = `Embeds from guides by the ${a.author}, ${a.licence} (${a.licenceUrl}).`;
  const frames = WORKSHEET_SAMPLE_IDS.map(
    (id) => `<iframe src="${worksheetSampleAddress(id)}" width="100%" height="400" frameborder="0" allowfullscreen></iframe>`,
  );
  return [head, ...frames].join("\n\n") + "\n";
}
