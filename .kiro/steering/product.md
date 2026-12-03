# Product

Kiroween 2026 entry, category Resurrection. Product name: **Afterclass** (lessons that carry on after the service ended), set only in `core/src/product.ts`; the spec directory stays `.kiro/specs/embed-resurrection/`. Everything in this repo is written by Kiro. Open source, MIT.

## Problem
Trinket (trinket.io), a browser coding platform used in classrooms for 13 years, shut down on 31 August 2026. Its notice: "Trinket shut down on August 31, 2026. The site is no longer operating, and trinkets, courses, assignments, and account data are no longer accessible. Downloads are no longer available. ... We are not able to retrieve content or accounts."

- Lesson pages, course sites and open textbooks embedded trinkets as iframes, e.g. `https://trinket.io/embed/python/007ce36640?toggleCode=true`. These are dead.
- A GitHub code search on 3 December 2026 found 4,536 public files still containing `trinket.io/embed/python`.
- Existing replacements give teachers a new editor or import an export saved before the shutdown. None restore an embed from its ID alone.
- Some embed pages were captured by the Internet Archive Wayback Machine. A raw capture contains a JavaScript object `trinketObject` whose HTML-escaped JSON holds the lesson files (e.g. `main.py`), name, language and last-updated time.
- Observed once: of 60 embed IDs sampled from public GitHub files, the archive answered for 41, and 9 of those 41 had a usable capture (HTTP 200, lesson object present). The 41 are not a random sample. That is one observation with its scope. It supports no statement about all embeds, so the product states none. It reports each embed's own state, plainly.
- Observed once: one real public worksheet (the Raspberry Pi Foundation Sense HAT guides, CC BY-SA 4.0, 14 distinct embeds) was read through the deployed proxy, 14 of 14, and its lessons ran in the Runner.

## What we build
Afterclass: a static web app that resurrects dead Trinket embeds. The maintainer deployed the fetch proxy in `proxy/` as a Cloudflare Worker; its address is `PROXY_URL` in `core/src/product.ts`, the published site uses it to retrieve captures, and the manual path (open the capture, copy the source, paste it) is the fallback and stays complete. The documents state what the proxy does and keeps from its source, and keep what was observed on the deployed Worker apart from what the source shows.

0. First run: one press ("Bring back a real worksheet") takes the 14 embed addresses of that worksheet (addresses and attribution only), fetches the lessons through the proxy at press time, shows the dead frames coming back one at a time, runs one lesson in view and shows the rewritten worksheet. If the proxy or archive fails, the bundled demonstration (a lesson written for this project) runs and the page says which one is showing. The first screen holds under 80 words.
1. Visitor pastes a dead embed URL, a bare trinket ID, or a chunk of page HTML/Markdown with several embeds.
2. For each embed, the app checks a prebuilt index of Wayback captures (ID, type, newest pre-shutdown capture timestamp, exact original URL, HTTP status; locations only). For an embed not in the index it asks `archive.org/wayback/available` (the one third-party request the main page makes). It shows exactly one status: **recoverable**, **not captured**, or **lookup unavailable**.
3. For a recoverable embed it retrieves the capture, extracts the files from `trinketObject`, and runs the lesson in the browser (Skulpt first; code editor, Run button, text output, turtle canvas).
4. It produces a replacement for the teacher to paste where the iframe was: a link/iframe to this app's static runner with the code compressed into the URL fragment. No server, no account needed.
5. It always shows the source: capture date, Wayback link, and that this is an archived copy by its original author.
6. It shows how the lesson came back in two parts: the capture that was found (date, address, files read), and the lesson run again (engine and why, emulator or runner, replacement size).

## Fidelity (don't overclaim)
- One recovered lesson ran offline with Skulpt 1.2.0 and its printed output matched CPython exactly. That is one lesson, not a guarantee.
- Trinket's `python` type originally ran in the browser on Skulpt. Its `python3` type ran on a server. Fidelity of `python3` lessons in a browser runtime is unknown. Report it per lesson; never assume it.
- Unknown: how many of the 4,536 files point to distinct embeds, and how many of those are captured. Only the 60 / 41 / 9 sample figures exist.

## Hard rules
- No other people's lesson code in the repo. The index stores capture locations only; lesson content is fetched at the visitor's request.
- No accounts, no tracking, no runtime LLM calls.
- Correctness over features. Never imply a lesson is recovered when it isn't. Never state a recovery rate for embeds in general.
- Wording: no uncontracted negatives in anything a judge sees (page, README, submission, usage write-up); say what the thing does.

## Interface
Restrained haunted/séance theme that never gets in the way: clear labels, obvious next action, keyboard accessible, readable contrast. A judge said: "Scare me, then make it easy." Atmosphere in the header and empty/failure states; plain UI in working areas. Respect `prefers-reduced-motion`.
