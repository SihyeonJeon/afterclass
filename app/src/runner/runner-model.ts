/**
 * Small pure helpers for the runner page (no DOM, no Skulpt).
 */

import type { FragmentPayload } from "../../../core/src/fragment";
import type { LessonFile } from "../../../core/src/types";
import { build as buildWaybackUrl } from "../../../core/src/wayback-url";

/**
 * Which file to run. Prefers `main.py`, then the first `.py` file, then the first file.
 * Returns null when there are no files.
 */
export function chooseMainFile(files: readonly LessonFile[]): string | null {
  const exact = files.find((f) => f.name === "main.py");
  if (exact) return exact.name;
  const py = files.find((f) => f.name.toLowerCase().endsWith(".py"));
  if (py) return py.name;
  return files[0]?.name ?? null;
}

/**
 * "20240115123456" -> "2024-01-15 12:34:56 UTC". Returns null when the text is not
 * 14 digits forming a plausible date and time.
 */
export function formatCaptureTimestamp(ts: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(ts);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number) as [number, number, number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 60) return null;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]} UTC`;
}

/**
 * Asset note text from a fragment payload. Names beyond the fragment cap are counted
 * in `omitted`; they are represented by empty names so the count in the note stays true.
 */
export function assetNamesForNote(names: readonly string[] | undefined, omitted: number | undefined): string[] {
  const out = [...(names ?? [])];
  const extra = typeof omitted === "number" && omitted > 0 ? omitted : 0;
  for (let i = 0; i < extra; i++) out.push("");
  return out;
}

/** What the Runner says about a lesson written for this project (Req 30.2). */
export const DEMO_PROVENANCE_TEXT =
  "This is a demonstration lesson written for this project. It isn't a recovered lesson and it wasn't captured by the Internet Archive.";

/** The run state text while a program runs: it says what ends it. */
export const RUNNING_STATE_TEXT = "Running, press Stop to end";

/**
 * The provenance statement the Runner shows, and the capture address (null when the payload's
 * address does not build a valid one, or for the demonstration lesson). One function, so the
 * Runner page, the zip's README and the standalone page say the same thing.
 */
export function provenanceFor(p: Pick<FragmentPayload, "captureTimestamp" | "originalUrl" | "demo">): { text: string; url: string | null } {
  if (p.demo === true) return { text: DEMO_PROVENANCE_TEXT, url: null };
  const date = formatCaptureTimestamp(p.captureTimestamp);
  const when = date ?? (p.captureTimestamp !== "" ? p.captureTimestamp : "date not recorded");
  let url: string | null = null;
  try {
    url = buildWaybackUrl(p.captureTimestamp, p.originalUrl);
  } catch {
    url = null;
  }
  return { text: `This is an archived copy by its original author. Captured by the Internet Archive on ${when}.`, url };
}
