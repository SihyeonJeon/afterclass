import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { TRINKET_SETTINGS, futureFor, languageRulesFor, rulesNote } from "../../core/src/language-rules";

const name = (type: string, src: string): string => languageRulesFor(type, src).name;

describe("languageRulesFor: the rule of trinket-oss wrapper.js", () => {
  it("uses the default rules for type python with no marker", () => {
    expect(name("python", "print 'a'\n")).toBe("default");
    expect(name("python", "")).toBe("default");
    expect(name("python", "x = 1\n#!/usr/bin/python2\n")).toBe("default"); // not on the first line
  });

  it("a #! line decides: 3 gives python3, any other digit gives python2", () => {
    expect(name("python", "#!/usr/bin/python3\nprint('a', 'b')")).toBe("python3");
    expect(name("python", "#!/usr/bin/env python3\n")).toBe("python3");
    expect(name("python", "#!/bin/python2\n")).toBe("python2");
    expect(name("python", "#!/usr/bin/python4\n")).toBe("python2");
    expect(name("python", "\n\n  #!/bin/python3\n")).toBe("python3"); // \s* spans blank lines, as in wrapper.js
    expect(name("python", "#!/bin/PYTHON3")).toBe("python3");
    expect(name("python", "#!/bin/sh\n")).toBe("default");
  });

  it("a version comment decides: 2 gives python2, any other digit gives the default rules", () => {
    expect(name("python", "# python 2\nprint 1")).toBe("python2");
    expect(name("python", "#python=2")).toBe("python2");
    expect(name("python", "# Python: 2")).toBe("python2");
    expect(name("python", "# python 3\n")).toBe("default");
    expect(name("python", "# python 3\n")).not.toBe("python3");
  });

  it("the version comment is read before a #! line", () => {
    expect(name("python", "# python 2\n#!/usr/bin/python3\n")).toBe("python2");
    expect(name("python", "#!/usr/bin/python3\n# python 2\n")).toBe("python3");
  });

  it("a lone carriage return does not hide the first line", () => {
    expect(name("python", "#!/bin/python3\rprint 1")).toBe("python3");
  });

  it("any other lesson type gets Python 3 flags", () => {
    for (const t of ["python3", "html", "", "unrecognized"]) expect(name(t, "# python 2\n")).toBe("python3");
  });

  it("always answers with one of three names and never throws", () => {
    fc.assert(
      fc.property(fc.string(), fc.constantFrom("python", "python3", "x"), (src, type) => {
        expect(["default", "python2", "python3"]).toContain(name(type, src));
      }),
      { numRuns: 300 },
    );
    expect(() => languageRulesFor("python", undefined as unknown as string)).not.toThrow();
  });

  it("every rules name has a sentence for the Runner page", () => {
    for (const src of ["", "# python 2\n", "#!/bin/python3\n"]) {
      expect(rulesNote(languageRulesFor("python", src))).toMatch(/^Language rules: /);
    }
    expect(rulesNote(languageRulesFor("python3", ""))).toBe("Language rules: Python 3.");
  });
});

describe("TRINKET_SETTINGS and futureFor", () => {
  it("the default settings differ from the Python 3 settings in print_function only", () => {
    const diff = Object.keys(TRINKET_SETTINGS.python3).filter((k) => TRINKET_SETTINGS.python3[k] !== TRINKET_SETTINGS.default[k]);
    expect(diff).toEqual(["print_function"]);
  });

  it("the python2 settings turn every Python 3 behaviour off, as wrapper.js does", () => {
    const on = Object.entries(TRINKET_SETTINGS.python2).filter(([, v]) => v === true).map(([k]) => k);
    expect(on).toEqual(["l_suffix", "silent_octal_literal"]);
  });

  const stock = {
    python2: { print_function: false, division: false, python3: false, silent_octal_literal: true, class_repr: false },
    python3: { print_function: true, division: true, python3: true, silent_octal_literal: false, class_repr: true },
  };
  const fork = {
    python2: { print_function: false, division: false, set_repr: false, silent_octal: true },
    python3: { print_function: true, division: true, set_repr: true, silent_octal: false },
  };

  it("takes Trinket's value for every key the engine has and adds no key", () => {
    const f = futureFor(stock, "default");
    expect(Object.keys(f).sort()).toEqual(Object.keys(stock.python3).sort());
    expect(f).toMatchObject({ print_function: false, division: true, class_repr: true, silent_octal_literal: false });
    expect(futureFor(fork, "default")).toEqual({ print_function: false, division: true, set_repr: true, silent_octal: false });
  });

  it("python2 rules start from the engine's python2 preset; the fork's silent_octal follows silent_octal_literal", () => {
    expect(futureFor(fork, "python2")).toEqual({ print_function: false, division: false, set_repr: false, silent_octal: true });
    expect(futureFor(stock, "python2")).toMatchObject({ division: false, python3: false, silent_octal_literal: true });
  });

  it("the stock python3 switch is on for python3 rules, and for the default rules only when asked", () => {
    expect(futureFor(stock, "python3")["python3"]).toBe(true);
    expect(futureFor(stock, "default")["python3"]).toBe(false);
    expect(futureFor(stock, "default", { needsPython3Switch: true })["python3"]).toBe(true);
    expect(futureFor(stock, "python2", { needsPython3Switch: true })["python3"]).toBe(false);
    expect(futureFor(stock, "default", { needsPython3Switch: true })["print_function"]).toBe(false);
  });
});
