/**
 * Shared core types. No DOM, no network, no Node-only APIs.
 */

export type TypeSegment =
  | "python" | "python3" | "html" | "glowscript"
  | "blocks" | "pygame" | "music" | "java" | "R";

export interface EmbedReference {
  trinketId: string;                 // 10, 12 or 24 lowercase hex chars
  typeSegment: TypeSegment | "unrecognized" | "unspecified";
  rawTypeSegment?: string;           // original text when unrecognized
  occurrenceCount: number;           // >= 1
  originalUrl?: string;              // present when parsed from a URL
}

export type ReferenceStatus = "recoverable" | "not captured" | "lookup unavailable";

export interface IndexEntry {
  trinketId: string;
  type: TypeSegment;
  newestCaptureTimestamp: string;    // 14 digits, as text
  /** The exact original URL of the capture, query string included. */
  originalUrl: string;
  /** HTTP status of the capture. The Index_Builder keeps only 200. */
  httpStatus: number;
  /** Set by the app for an entry found by the live check instead of the shipped index. */
  foundBy?: "index" | "live check";
}

export interface LookupResult {
  reference: EmbedReference;
  status: ReferenceStatus;
  entry?: IndexEntry;                // present only when status === "recoverable"
  /**
   * Present only when status === "not captured" because the reference named a
   * type that differs from the type the index holds for the same ID. It is the
   * type that IS captured, so the UI can suggest trying it.
   */
  capturedType?: TypeSegment;
  /** How the status was reached when the live check had a part in it. Absent for a plain index answer. */
  basis?: "live check found" | "live check nothing" | "live check unavailable" | "live check skipped";
  /** Why the live check could not answer, when `basis` is "live check unavailable" or "live check skipped". */
  liveCheckReason?: string;
}

export interface LessonFile {
  name: string;
  content: string;
}

export interface Lesson {
  files: LessonFile[];
  name: string;
  language: string;                  // Trinket's `lang` value
  lastUpdated?: string;              // ISO timestamp text as found in the capture, optional
  /**
   * Names of the `assets` entries (images etc.) that Trinket hosted. Their URLs
   * pointed at Trinket's own storage, which is offline. They are never fetched
   * and never recovered; only the names are kept.
   */
  assetNames: string[];
  /**
   * The same `assets` entries with the `url` as written in the capture (empty text when the
   * capture has none). Never fetched by the extractor. Same length and order as `assetNames`.
   * The URL points at Trinket's storage; it is only used to build an Internet Archive image
   * URL after the visitor opts in (Req 19).
   */
  assetReferences: AssetReference[];
  /**
   * `shortCode` of the lesson object when it is a string: in 7 of 7 real captures, the
   * 10-character embed ID. Used only to check a pasted page against the embed it was pasted for.
   */
  shortCode?: string;
  /**
   * `id` of the lesson object when it is a string: in 7 of 7 real captures, a 24-character
   * hexadecimal string. Whether it equals a 24-character embed ID is presumed, not verified.
   */
  objectId?: string;
}

export interface AssetReference {
  name: string;
  url: string;
}

export type ExtractionErrorKind =
  | "no-lesson-object" | "malformed-json" | "invalid-shape" | "truncated-input";

export interface ExtractionError {
  kind: ExtractionErrorKind;
  field?: string;                    // set for invalid-shape
  message: string;
}

export type ExtractionResult =
  | { ok: true; lesson: Lesson }
  | { ok: false; error: ExtractionError };
