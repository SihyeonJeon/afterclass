/**
 * Repository scan (Requirements 14.2, 14.5).
 *
 * Every `trinketObject = {...}` under tests/fixtures/ must carry `"__fixture": true`, and
 * every index shard under app/public/index/ and tests/fixtures/index/ may hold only the
 * five-tuple [ID, type, timestamp, original URL, HTTP status]. Nothing here executes or renders the pages.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { decodeShard, decodeShardTuple } from "../../core/src/index-lookup";

const ROOT = join(__dirname, "..", "..");
const FIXTURE_DIR = join(ROOT, "tests", "fixtures");
const INDEX_DIRS = [
  join(ROOT, "app", "public", "index"),
  join(ROOT, "tests", "fixtures", "index"),
  join(ROOT, "app", "public", "demo", "index"),
];

const MARKER = "trinketObject";
const MARKER_KEY = '"__fixture":true';
/** Same-shaped assignment the extractor accepts: marker, `=`, then the object. */
const ASSIGN_RE = /^\s*=\s*/;

export interface MarkerProblem {
  offset: number;
  reason: string;
}

/** Finds the balanced `{...}` starting at `start`, string- and escape-aware. */
function balancedObject(text: string, start: number): string | undefined {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return undefined;
}

/**
 * Check every `trinketObject = {` in `text`. Mentions in prose (no assignment) are not
 * objects and are ignored. A complete object must parse and have `__fixture === true`.
 * A truncated object cannot be parsed, so it must at least begin with the marker key,
 * which the fixture generator always writes first.
 */
export function findMarkerProblems(text: string): MarkerProblem[] {
  const problems: MarkerProblem[] = [];
  let from = text.indexOf(MARKER);
  while (from !== -1) {
    const after = text.slice(from + MARKER.length);
    const assign = ASSIGN_RE.exec(after);
    if (assign && after[assign[0].length] === "{") {
      const start = assign[0].length;
      const json = balancedObject(after, start);
      if (json === undefined) {
        const head = after.slice(start + 1).replace(/\s+/g, "");
        if (head.length > 0 && !MARKER_KEY.startsWith(head) && !head.startsWith(MARKER_KEY)) {
          problems.push({ offset: from, reason: "truncated object does not start with __fixture" });
        }
      } else {
        let parsed: unknown;
        try {
          parsed = JSON.parse(json);
        } catch {
          problems.push({ offset: from, reason: "object is not valid JSON" });
        }
        if (parsed !== undefined) {
          const flag =
            typeof parsed === "object" && parsed !== null
              ? (parsed as Record<string, unknown>)["__fixture"]
              : undefined;
          if (flag !== true) problems.push({ offset: from, reason: "__fixture is not true" });
        }
      }
    } else if (assign && after.slice(assign[0].length).length > 0) {
      problems.push({ offset: from, reason: "assignment is not followed by an object" });
    }
    from = text.indexOf(MARKER, from + MARKER.length);
  }
  return problems;
}

/** Problems with one index file's text. The manifest has its own fixed key set. */
export function findIndexProblems(fileName: string, text: string): string[] {
  const problems: string[] = [];
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return ["not valid JSON"];
  }
  if (text.includes(MARKER)) problems.push("index file mentions trinketObject");
  if (fileName === "manifest.json") {
    const keys = typeof json === "object" && json !== null ? Object.keys(json).sort() : [];
    if (keys.join(",") !== "buildDate,captureCutoff,complete,entryCount,missing,shardPrefixes,totalsByType") {
      problems.push(`manifest keys are ${keys.join(",")}`);
    }
    return problems;
  }
  if (!Array.isArray(json)) return [...problems, "shard is not an array"];
  json.forEach((tuple, i) => {
    if (!Array.isArray(tuple) || tuple.length !== 5) problems.push(`entry ${i} is not a five-tuple`);
    else if (!tuple.slice(0, 4).every((v) => typeof v === "string") || typeof tuple[4] !== "number") problems.push(`entry ${i} has a field of the wrong type`);
    else if (!String(tuple[3]).startsWith("https://trinket.io/embed/")) problems.push(`entry ${i} is not a trinket embed location`);
    else if (tuple[4] !== 200) problems.push(`entry ${i} has status ${String(tuple[4])}`);
    else if (decodeShardTuple(tuple) === null) problems.push(`entry ${i} is not a valid tuple`);
  });
  if (problems.length === 0 && decodeShard(json) === null) problems.push("shard rejected by decodeShard");
  return problems;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("scan logic (in-memory)", () => {
  const page = (obj: string) => `<script>\ntrinketObject = ${obj};\n</script>`;

  it("accepts an object with __fixture true", () => {
    expect(findMarkerProblems(page('{"__fixture":true,"code":"x"}'))).toEqual([]);
  });
  it("rejects a page without the marker", () => {
    expect(findMarkerProblems(page('{"code":"print(1)","lang":"python"}'))).toHaveLength(1);
  });
  it("rejects __fixture that is not exactly true", () => {
    expect(findMarkerProblems(page('{"__fixture":"true"}'))).toHaveLength(1);
    expect(findMarkerProblems(page('{"__fixture":false}'))).toHaveLength(1);
  });
  it("ignores __fixture text inside a string value", () => {
    expect(findMarkerProblems(page('{"code":"\\"__fixture\\":true"}'))).toHaveLength(1);
  });
  it("ignores prose mentions and finds every assignment", () => {
    expect(findMarkerProblems("no trinketObject here")).toEqual([]);
    const two = page('{"__fixture":true}') + page('{"a":1}');
    expect(findMarkerProblems(two)).toHaveLength(1);
  });
  it("rejects a truncated object that does not start with the marker key", () => {
    expect(findMarkerProblems('trinketObject = {"code":"abc')).toHaveLength(1);
    expect(findMarkerProblems('trinketObject = {"__fi')).toEqual([]);
  });
  it("flags index entries beyond the five-tuple", () => {
    const ok = '[["00aa000011","python","20190304101112","https://trinket.io/embed/python/00aa000011",200]]';
    expect(findIndexProblems("00.json", ok)).toEqual([]);
    const extra = '[["00aa000011","python","20190304101112","https://trinket.io/embed/python/00aa000011",200,"code"]]';
    expect(findIndexProblems("00.json", '[["00aa000011","python","20190304101112","https://example.org/x",200]]')).not.toEqual([]);
    expect(findIndexProblems("00.json", '[["00aa000011","python","20190304101112","https://trinket.io/embed/python/00aa000011",404]]')).not.toEqual([]);
    expect(findIndexProblems("00.json", extra)).not.toEqual([]);
    expect(findIndexProblems("00.json", '[{"id":"00aa000011"}]')).not.toEqual([]);
    expect(findIndexProblems("manifest.json", '{"shardPrefixes":[],"entryCount":0,"buildDate":"x","code":"y"}')).not.toEqual([]);
    const manifest = '{"shardPrefixes":[],"entryCount":0,"buildDate":"x","complete":true,"missing":[],"totalsByType":{},"captureCutoff":"20260831000000"}';
    expect(findIndexProblems("manifest.json", manifest)).toEqual([]);
  });
});

describe("repository scan", () => {
  it("every trinketObject under tests/fixtures/ is marked __fixture: true", () => {
    // The .ts files are the fixture generator's source; they mention the marker only
    // inside string literals, not as page content.
    const files = walk(FIXTURE_DIR).filter((f) => !f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    const bad = files.flatMap((f) =>
      findMarkerProblems(readFileSync(f, "utf8")).map((p) => `${relative(ROOT, f)}@${p.offset}: ${p.reason}`),
    );
    expect(bad).toEqual([]);
  });

  it("at least one capture fixture is actually scanned", () => {
    const hits = walk(FIXTURE_DIR).filter((f) => !f.endsWith(".ts")).filter((f) => readFileSync(f, "utf8").includes('trinketObject = {"__fixture":true'));
    expect(hits.length).toBeGreaterThan(0);
  });

  it("index files hold only the five-tuple and no lesson content", () => {
    const files = INDEX_DIRS.flatMap((d) => walk(d));
    expect(files.length).toBeGreaterThan(0);
    const bad = files.flatMap((f) =>
      findIndexProblems(f.slice(f.lastIndexOf("/") + 1), readFileSync(f, "utf8")).map(
        (p) => `${relative(ROOT, f)}: ${p}`,
      ),
    );
    expect(bad).toEqual([]);
  });

  it("the demonstration capture is a marked fixture and its copy under app/public/demo/ is identical", () => {
    const a = readFileSync(join(ROOT, "tests", "fixtures", "demo", "capture.html"), "utf8");
    const b = readFileSync(join(ROOT, "app", "public", "demo", "capture.html"), "utf8");
    expect(b).toBe(a);
    expect(a).toContain('trinketObject = {"__fixture":true');
    expect(findMarkerProblems(a)).toEqual([]);
    for (const f of ["manifest.json", "de.json"]) {
      expect(readFileSync(join(ROOT, "app", "public", "demo", "index", f), "utf8")).toBe(
        readFileSync(join(ROOT, "tests", "fixtures", "demo", "index", f), "utf8"),
      );
    }
  });
});
