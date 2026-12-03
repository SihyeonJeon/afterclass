/**
 * Language rules for a lesson of type `python` (Req 44). Pure; no DOM, no network.
 *
 * Trinket's own page ran the `python` type on Skulpt and chose the language flags from the
 * first lines of the program. The rule below is read from `public/js/skulpt/wrapper.js` in
 * `github.com/trinketapp/trinket-oss` (revision 1426558f263eafb2a796a00c084d28c0a59f7fd4,
 * lines 344 to 425). The three settings objects are copied value for value in
 * TRINKET_SETTINGS.
 *
 * The rule, in the order the file applies it:
 *  1. A line `# python 2` or `# python: 3` (any case, `=` or `:` or nothing between the word
 *     and the digit) selects `python2` for the digit 2 and the DEFAULT settings for any other
 *     digit. The comment must be the first non-blank text of the program.
 *  2. Otherwise a first line `#!...python<digit>` selects `python3` for the digit 3 and
 *     `python2` for any other digit.
 *  3. Otherwise the DEFAULT settings, which are Python 3 behaviour for everything except
 *     `print_function: false`. That means the print statement is accepted and `print(a, b)`
 *     shows a tuple, as it did on Trinket.
 *
 * The type `python3` ran on a server on Trinket and this rule did not apply to it, so the
 * Runner gives it the engine's own Python 3 flags, as before.
 */

export type RulesName = "default" | "python2" | "python3";

type Flag = boolean | null;
export type Settings = Readonly<Record<string, Flag>>;

/** The three settings objects of wrapper.js, value for value. */
export const TRINKET_SETTINGS: Readonly<Record<RulesName, Settings>> = {
  default: {
    print_function: false,
    division: true,
    absolute_import: null,
    unicode_literals: true,
    set_repr: true,
    class_repr: true,
    inherit_from_object: true,
    super_args: true,
    octal_number_literal: true,
    bankers_rounding: true,
    python_version: true,
    dunder_next: true,
    dunder_round: true,
    exceptions: true,
    no_long_type: true,
    ceil_floor_int: true,
    l_suffix: false,
    silent_octal_literal: false,
  },
  python2: {
    print_function: false,
    division: false,
    absolute_import: null,
    unicode_literals: false,
    set_repr: false,
    class_repr: false,
    inherit_from_object: false,
    super_args: false,
    octal_number_literal: false,
    bankers_rounding: false,
    python_version: false,
    dunder_next: false,
    dunder_round: false,
    exceptions: false,
    no_long_type: false,
    ceil_floor_int: false,
    l_suffix: true,
    silent_octal_literal: true,
  },
  python3: {
    print_function: true,
    division: true,
    absolute_import: null,
    unicode_literals: true,
    set_repr: true,
    class_repr: true,
    inherit_from_object: true,
    super_args: true,
    octal_number_literal: true,
    bankers_rounding: true,
    python_version: true,
    dunder_next: true,
    dunder_round: true,
    exceptions: true,
    no_long_type: true,
    ceil_floor_int: true,
    l_suffix: false,
    silent_octal_literal: false,
  },
};

export interface LanguageRules {
  name: RulesName;
  /** Why this name was chosen, in plain words. */
  reason: string;
}

/** Same pattern text as wrapper.js. No `m` flag: `^` is the start of the program. */
const HASHBANG = /^\s*#!.*?python(\d)/i;
const VERSION_COMMENT = /^\s*#\s*python\s*[=:]?\s*(\d)/i;

/**
 * Rules for a program of the given lesson type. `mainSource` is the main file as it will run.
 * Never throws.
 */
export function languageRulesFor(type: string, mainSource: string): LanguageRules {
  if (type !== "python") {
    return { name: "python3", reason: "Python 3 flags (this lesson type ran on a server on Trinket)." };
  }
  // wrapper.js adds a newline after a lone carriage return before it reads the first lines.
  const code = typeof mainSource === "string" ? mainSource.replace(/\r(?!\n)/gm, "\r\n") : "";
  const version = VERSION_COMMENT.exec(code);
  if (version !== null) {
    return version[1] === "2"
      ? { name: "python2", reason: "the first line asks for Python 2 (`# python 2`)." }
      : { name: "default", reason: `the first line names version ${version[1]} in a comment, which leaves Trinket's default rules.` };
  }
  const hashbang = HASHBANG.exec(code);
  if (hashbang !== null) {
    return hashbang[1] === "3"
      ? { name: "python3", reason: "the first line is a `#!` line for Python 3." }
      : { name: "python2", reason: `the first line is a \`#!\` line for python${hashbang[1]}, which Trinket read as Python 2.` };
  }
  return { name: "default", reason: "Trinket's default rules for the python type." };
}

/** The presets an engine ships (`Sk.python2` and `Sk.python3`). */
export interface EnginePresets {
  python2: Readonly<Record<string, unknown>>;
  python3: Readonly<Record<string, unknown>>;
}

/**
 * The `__future__` object to give an engine for the chosen rules.
 *
 * The two engines ship different sets of keys (stock 1.2.0 has `python3` and
 * `silent_octal_literal`, the fork has `set_repr`, `dunder_next` and `silent_octal`), and
 * neither has `l_suffix`. So the object starts as the engine's own preset (`python2` for the
 * python2 rules, `python3` otherwise) and every key the engine already has takes Trinket's value
 * for it. Trinket's `silent_octal_literal` fills the fork's `silent_octal`. A key Trinket's
 * objects do not mention keeps the engine's value, except the stock engine's `python3` switch,
 * which is on for the python3 rules only. Trinket's own engine had no such key. In stock 1.2.0 the
 * switch removes `raw_input` and is also the only thing that lets an f-string parse (measured:
 * with print_function true and the switch off the f-string still fails, with the switch on and
 * print_function false it parses). So under the default rules a lesson that contains an f-string
 * (`needsPython3Switch`) gets the switch on, and loses `raw_input`, which a lesson written with
 * f-strings does not use. Under the python2 rules the switch stays off and an f-string stops with
 * the engine's own SyntaxError ("f-strings are not supported in Python 2"). `l_suffix` is dropped
 * because no engine reads it.
 */
export function futureFor(
  presets: EnginePresets,
  rules: RulesName,
  options: { needsPython3Switch?: boolean } = {},
): Record<string, unknown> {
  const base = rules === "python2" ? presets.python2 : presets.python3;
  const out: Record<string, unknown> = { ...base };
  const trinket = TRINKET_SETTINGS[rules];
  for (const key of Object.keys(out)) {
    if (Object.prototype.hasOwnProperty.call(trinket, key)) out[key] = trinket[key];
  }
  if ("silent_octal" in out) out["silent_octal"] = trinket["silent_octal_literal"];
  if ("python3" in out) out["python3"] = rules === "python3" || (rules === "default" && options.needsPython3Switch === true);
  return out;
}

/** One sentence for the Runner page, naming the rules and what they change for the reader. */
export function rulesNote(rules: LanguageRules): string {
  switch (rules.name) {
    case "default":
      return (
        "Language rules: Trinket's defaults for this type. The print statement is accepted, print(a, b) shows a tuple, " +
        "and / between integers gives a fraction."
      );
    case "python2":
      return (
        `Language rules: Python 2, because ${rules.reason} The print statement is accepted, print(a, b) shows a tuple, ` +
        "and / between two integers gives an integer."
      );
    case "python3":
      return "Language rules: Python 3.";
  }
}
