/**
 * The heading of a running lesson. The title is whatever the lesson's author typed, and some
 * authors left a bare number (the sample worksheet has lessons titled "3" and "13") or nothing.
 * Such a title alone reads as a stray digit, so the heading is built from facts the page holds:
 * the lesson's ID (from the capture address) and the title as stored. Nothing is invented, and a
 * real title is shown unchanged. Pure: no DOM, never throws.
 */

const ID_IN_ADDRESS = /\/embed\/[a-z0-9]+\/([0-9a-f]{10}|[0-9a-f]{12}|[0-9a-f]{24})(?![0-9a-f])/i;

/** True for an empty title or one with no letter in it (digits, punctuation, spaces only). */
export function isBareTitle(name: unknown): boolean {
  return typeof name !== "string" || !/\p{L}/u.test(name);
}

/** The Trinket ID inside an embed address, or undefined. */
export function idFromAddress(originalUrl: unknown): string | undefined {
  if (typeof originalUrl !== "string") return undefined;
  const m = ID_IN_ADDRESS.exec(originalUrl);
  return m === null ? undefined : m[1]!.toLowerCase();
}

export function lessonHeading(name: unknown, originalUrl?: unknown): string {
  const title = typeof name === "string" ? name.trim() : "";
  if (!isBareTitle(title)) return title;
  const id = idFromAddress(originalUrl);
  const subject = id !== undefined ? `Lesson ${id}` : "Archived lesson";
  return title === "" ? `${subject}, with no title from its author` : `${subject}, titled "${title}" by its author`;
}
