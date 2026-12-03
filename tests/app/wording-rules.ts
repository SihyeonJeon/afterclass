/**
 * The wording rules (Req 38) as a function. `checkWording(text)` returns one message per broken
 * rule. Used by `wording.test.ts` on the documents a judge reads and on the strings the app and
 * the Runner show.
 *
 * Exempt, because they are code identifiers, quoted error messages or licence texts: fenced code
 * blocks, inline code, HTML comments, and anything between `<!-- wording:exempt -->` and
 * `<!-- /wording:exempt -->`. Table rows are checked like prose: each cell becomes a sentence.
 */

export interface WordingOptions {
  /** Zero uncontracted negatives, from the extended list (Req 38.2). Default false: at most 2 of the short list. */
  strict?: boolean;
  /** Count em dashes against the allowance of 3 per 1000 words. Default true. */
  emDashes?: boolean;
}

/** A table row as plain text: the separator row vanishes and each cell ends with a full stop. */
function tableRowAsText(line: string): string {
  if (/^\s*\|?[\s:|-]+\|?\s*$/.test(line)) return "";
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim())
    .filter((cell) => cell !== "")
    .map((cell) => (/[.!?]$/.test(cell) ? cell : `${cell}.`))
    .join(" ");
}

/** Text with the exempt parts removed. */
export function stripExempt(text: string): string {
  return text
    .replace(/<!-- wording:exempt -->[\s\S]*?<!-- \/wording:exempt -->/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ")
    .split("\n")
    .map((line) => (/^\s*\|/.test(line) ? tableRowAsText(line) : line))
    .join("\n");
}

const count = (text: string, re: RegExp): number => (text.match(re) ?? []).length;
const found = (text: string, re: RegExp): string[] => [...text.matchAll(re)].map((m) => m[0]);

const UNCONTRACTED = /\b(?:does not|is not|are not|was not|do not)\b/gi;
/** Every uncontracted negative the strict rule refuses. "cannot" and "can not" count. */
const UNCONTRACTED_STRICT = /\b(?:(?:does|do|did|is|are|was|were|has|have|had|will|would|could|should|must|can|might|need) not|cannot)\b/gi;
const FREQUENCY = /\b(?:usually|typically|generally|roughly|mainly|commonly|widely|slightly|gradually|often|mostly|largely|frequently|sometimes|somewhat|fairly|relatively)\b/gi;
const TENDS = /\b(?:tends? to|depends? on|depending on)\b/gi;
const NOT_BUT = /\bnot\b[^.;:!?\n]{1,80}?,?\s+but\b/gi;
const BANNED: [RegExp, string][] = [
  [/\brather than\b/i, '"rather than"'],
  [/\bwhich is why\b/i, '"which is why"'],
  [/\b(?:genuine|genuinely|honestly|frankly|truly|sincerely)\b/i, "a sincerity adverb"],
  [/\b(?:reliable|reliably|trustworthy|dependable)\b/i, "a trust adjective"],
  [/\bworth (?:knowing|noting|mentioning)\b/i, "a value-judgement lead-in"],
  [/\bnon-negotiable\b/i, '"non-negotiable"'],
  [/\bbuilt around\b/i, '"built around"'],
  [/\bcarr(?:ies|ied|ying)\b/i, '"carries"'],
  [/\bcarry (?!on\b|out\b|over\b|forward\b)/i, '"carry"'],
  [/\u2013/, "an en dash"],
];
/** A question followed by a one-word answer: "Why? Cost." */
const QUESTION_ANSWER = /\?["')\]]*\s+[A-Za-z]+[.!](?:\s|$)/g;

export function checkWording(raw: string, options: WordingOptions = {}): string[] {
  const text = stripExempt(raw);
  const out: string[] = [];
  const strict = options.strict === true;
  const un = found(text, strict ? UNCONTRACTED_STRICT : UNCONTRACTED);
  if (strict && un.length > 0) out.push(`${un.length} uncontracted negatives (none allowed): ${[...new Set(un.map((s) => s.toLowerCase()))].join(", ")}`);
  else if (un.length > 2) out.push(`${un.length} uncontracted negatives (at most 2): ${[...new Set(un.map((s) => s.toLowerCase()))].join(", ")}`);
  for (const m of found(text, NOT_BUT)) out.push(`"not X but Y": ${m}`);
  const freq = found(text, FREQUENCY);
  if (freq.length > 2) out.push(`${freq.length} frequency or degree qualifiers (at most 2): ${[...new Set(freq.map((s) => s.toLowerCase()))].join(", ")}`);
  const tends = found(text, TENDS);
  if (tends.length > 2) out.push(`${tends.length} of "tends to" / "depends on" (at most 2)`);
  for (const [re, what] of BANNED) {
    const m = re.exec(text);
    if (m !== null) out.push(`${what}: ${m[0]}`);
  }
  for (const m of found(text, QUESTION_ANSWER)) out.push(`question answered in the next word: ${m.trim()}`);
  if (options.emDashes !== false) {
    const dashes = count(text, /\u2014/g);
    const words = text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
    if (dashes > (words * 3) / 1000) out.push(`${dashes} em dashes in ${words} words (at most 3 per 1000)`);
  }
  return out;
}
