import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  TOOLBAR_NOTE,
  describeDiagnosis,
  detectPlatform,
  diagnoseInput,
  hasToolbar,
  keysFor,
  manualSteps,
} from "../../core/src/capture-input";

const UA = {
  chromeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  edgeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0",
  firefoxMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:130.0) Gecko/20100101 Firefox/130.0",
  chromeMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  safariMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  safariIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
};

describe("detectPlatform and keysFor", () => {
  it("names the keys for each platform", () => {
    const k = (ua: string, platform = "", maxTouchPoints = 0) => keysFor(detectPlatform({ userAgent: ua, platform, maxTouchPoints }));
    expect(k(UA.chromeWin, "Win32")).toMatchObject({ viewSource: "Ctrl+U", selectAll: "Ctrl+A", copy: "Ctrl+C" });
    expect(k(UA.edgeWin, "Win32").viewSource).toBe("Ctrl+U");
    expect(k(UA.firefoxLinux, "Linux x86_64").viewSource).toBe("Ctrl+U");
    expect(k(UA.chromeMac, "MacIntel")).toMatchObject({ viewSource: "Cmd+Option+U", selectAll: "Cmd+A", copy: "Cmd+C" });
    expect(k(UA.firefoxMac, "MacIntel").viewSource).toBe("Cmd+U");
    const safari = k(UA.safariMac, "MacIntel");
    expect(safari.viewSource).toBe("Cmd+Option+U");
    expect(safari.viewSourceNote).toContain("Develop menu");
  });

  it("detects browser, system and touch", () => {
    expect(detectPlatform({ userAgent: UA.edgeWin, platform: "Win32" })).toEqual({ os: "windows", browser: "edge", touch: false });
    expect(detectPlatform({ userAgent: UA.safariIphone, platform: "iPhone", maxTouchPoints: 5 })).toEqual({ os: "ios", browser: "safari", touch: true });
    expect(detectPlatform({ userAgent: UA.chromeAndroid, platform: "Linux armv81", maxTouchPoints: 5 })).toEqual({ os: "android", browser: "chrome", touch: true });
    // iPadOS reports a Mac user agent; touch points tell it apart.
    expect(detectPlatform({ userAgent: UA.safariMac, platform: "MacIntel", maxTouchPoints: 5 }).os).toBe("ios");
    expect(detectPlatform({ userAgent: "" })).toEqual({ os: "other", browser: "other", touch: false });
  });

  it("gives every platform's keys when it can't tell", () => {
    const k = keysFor(detectPlatform({ userAgent: "jsdom" }));
    expect(k.viewSource).toContain("Ctrl+U");
    expect(k.viewSource).toContain("Cmd+Option+U");
    expect(k.viewSource).toContain("Cmd+U");
  });

  it("says which route a phone should use", () => {
    const ios = manualSteps(detectPlatform({ userAgent: UA.safariIphone, platform: "iPhone", maxTouchPoints: 5 }));
    expect(ios.copyStep).toContain("no view source");
    expect(ios.saveStep).toContain("Web Archive");
    expect(ios.phoneNote).toContain("saved-file route");
    expect(ios.phoneNote).toContain("hasn't been tested on a phone");
    const android = manualSteps(detectPlatform({ userAgent: UA.chromeAndroid, platform: "Linux armv81", maxTouchPoints: 5 }));
    expect(android.copyStep).toContain("view-source:");
    expect(android.saveStep).toContain("Download page");
    const desktop = manualSteps(detectPlatform({ userAgent: UA.chromeMac, platform: "MacIntel" }));
    expect(desktop.copyStep).toContain("Cmd+Option+U");
    expect(desktop.saveStep).toContain("drop the file");
    expect(desktop.phoneNote).toBeUndefined();
  });

  it("never throws on any user agent", () => {
    fc.assert(fc.property(fc.string(), fc.string(), fc.integer(), (userAgent, platform, maxTouchPoints) => {
      const p = detectPlatform({ userAgent, platform, maxTouchPoints });
      expect(manualSteps(p).copyStep.length).toBeGreaterThan(0);
    }));
  });
});

describe("diagnoseInput: the wrong thing, named", () => {
  const steps = "Steps follow.";
  const cases: [string, string, string, string][] = [
    ["empty", "  \n", "empty", "Nothing arrived"],
    ["a Wayback address", "https://web.archive.org/web/20260324213124id_/https://trinket.io/embed/python/0123456789?toggleCode=true", "link", "address of the capture"],
    ["a view-source address", "view-source:https://web.archive.org/web/20260324213124id_/https://trinket.io/embed/python/0123456789", "link", "address of the capture"],
    ["a dropped uri-list", "# comment\r\nhttps://web.archive.org/web/2026id_/https://trinket.io/embed/python/0123456789\r\n", "link", "address of the capture"],
    ["Trinket's notice", "<html><body><h1>Trinket embed notice</h1><p>This Trinket is no longer available</p></body></html>", "shutdown-notice", "shutdown notice"],
    ["the archive's 404 page", "<html><body><p class=\"error-text\">Wayback Machine has not archived that URL.</p></body></html>", "not-archived", "\"not archived\" page"],
    ["rendered text", "Run\nmain.py\nThis Trinket shows a lesson\n", "visible-text", "text of the page as it looks"],
    ["a page with no lesson", "<!DOCTYPE html><html><head></head><body><div>player</div></body></html>", "page-without-lesson", "no lesson in it"],
    ["a toolbar page with no lesson", "<html><head><script src=\"https://web-static.archive.org/_static/js/bundle-playback.js\"></script></head><body></body></html>", "toolbar-without-lesson", "toolbar version"],
  ];
  for (const [name, text, kind, said] of cases) {
    it(name, () => {
      const d = diagnoseInput(text);
      expect(d.kind).toBe(kind);
      const message = describeDiagnosis(d, steps);
      expect(message).toContain(said);
      expect(message).toContain(steps);
    });
  }

  it("names an MHTML file as the cause when its scripts are missing", () => {
    expect(diagnoseInput("<html></html>", "mhtml").kind).toBe("mhtml-without-scripts");
    expect(describeDiagnosis({ kind: "mhtml-without-scripts" }, "")).toContain("leave the page's scripts out");
  });

  it("returns the address of a link without the view-source prefix", () => {
    expect(diagnoseInput("view-source:https://web.archive.org/web/1id_/https://trinket.io/embed/python/0123456789")).toEqual({
      kind: "link",
      url: "https://web.archive.org/web/1id_/https://trinket.io/embed/python/0123456789",
    });
  });

  it("recognizes the toolbar markers and keeps its note plain", () => {
    expect(hasToolbar("__wm.wombat('https://trinket.io/embed/python/0123456789')")).toBe(true);
    expect(hasToolbar("<html>player</html>")).toBe(false);
    expect(TOOLBAR_NOTE).toContain("id_");
  });

  it("never throws, and always answers with one kind", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.constantFrom("text" as const, "mhtml" as const, "webarchive" as const), (text, container) => {
        const d = diagnoseInput(text, container);
        expect(typeof describeDiagnosis(d, "x")).toBe("string");
      }),
      { numRuns: 300 },
    );
  });
});
