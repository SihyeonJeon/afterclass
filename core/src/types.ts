/**
 * Shared core types. No DOM, no network, no Node-only APIs.
 */

export type TypeSegment =
  | "python" | "python3" | "html" | "glowscript"
  | "blocks" | "pygame" | "music" | "java" | "R";

export interface EmbedReference {
  trinketId: string;                 // 10 or 12 lowercase hex chars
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
  originalUrl: string;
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
}

export interface LessonFile {
  name: string;
  content: string;
}

export interface Lesson {
  files: LessonFile[];
  name: string;
  language: string;                  // Trinket's own language/type string
  lastUpdated?: string;              // ISO-ish text as found in the capture, optional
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
