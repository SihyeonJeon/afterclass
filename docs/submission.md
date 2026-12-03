# Afterclass: text for the Devpost form

Each section below is ready to paste. Facts and numbers come from files in this repository; the file is named where a judge can check it.

## 1. Name, category and tagline

**Name:** Afterclass

**Category:** Resurrection

**Tagline (117 characters):** Dead Trinket lesson embeds come back as runnable pages, rebuilt from the Internet Archive's Wayback Machine captures.

## 2. Description of features and functionality

### The problem

Trinket (trinket.io) was a browser coding platform used in classrooms for 13 years. It shut down on 31 August 2026. Its own notice says trinkets, courses and assignments are "no longer accessible", and that downloads are gone too. The notice adds that the open source release "does not restore access to content". Lesson pages, course sites and open textbooks still hold `<iframe>` embeds such as `https://trinket.io/embed/python/007ce36640`, and every one of them is now a blank frame. A GitHub code search on 3 December 2026 found 4,536 public files that still contain `trinket.io/embed/python`.

Existing replacements give a teacher a new editor, or import an export saved before the shutdown. None of them restores an embed from its ID alone.

### Who it is for

Teachers and authors of lesson pages, course sites and open textbooks that still point at Trinket embeds.

### What the visitor does

1. Paste a dead embed address, a bare Trinket ID, or a whole page of HTML or Markdown with several embeds.
2. Choose "Look for these embeds". Each embed gets exactly one status: recoverable, not captured, or lookup unavailable. The page checks an index of Wayback captures that ships with it (15,499 embed IDs). For an ID that isn't in the index it asks `archive.org/wayback/available`, the only third-party request the main page makes.
3. For a recoverable embed, choose "Recover this lesson". The page shows a link to the capture on web.archive.org. Open it in a new tab, copy the page source, and paste it into the box (or drop the saved file on it). This copy step is done by hand because the archive sends no CORS headers, so a browser page can't read the capture itself.
4. The page reads the lesson out of the capture as text. It never runs or displays the archived page. A Python lesson then appears with an editor, a Run button, a text output pane and a turtle canvas. An `html` lesson appears with the same editor, a Refresh button and the page in a sandboxed frame. A lesson of another type is shown as read-only files with its source and offered as a zip.
5. Copy the replacement: a link, or an iframe snippet, to this app's static runner page. The lesson's code is compressed into the part of the address after the `#`, so the link needs no server and no account.

### What the visitor gets

- The lesson running again in the browser, with its code visible and editable.
- A replacement link or iframe for the place where the dead embed was.
- The source of the lesson on screen: the capture date, a link to the Wayback capture, and the statement that this is an archived copy by its original author.
- A fidelity class for that lesson (runs here, runs with notes, cannot run here) with the reason.

### What the page says when a lesson can't come back

Most dead embeds can't be recovered, and the page says so for each one. "Not captured" means this app found no capture, and the note adds that the live check misses captures whose address had a query string such as `?toggleCode=true`. It never says that no archived copy exists. "Lookup unavailable" means the index or the live check failed, so the embed wasn't checked. A capture page that has no lesson object, is cut short or belongs to a different embed is named as such, and nothing is run or produced for it. A lesson that needs something no engine here provides (for example a server-side type) gets the class "cannot run here", with the cause named and its files shown read-only.

### Measured numbers and their scope

- Of 60 embed IDs sampled from public GitHub files, the archive answered for 41, and 9 of those 41 had a usable capture (HTTP 200 with the lesson object). The 41 aren't a random sample. How many of the 4,536 files point to distinct embeds, and how many of those are captured, is unknown.
- The index lists 15,499 embed IDs with a capture before the shutdown (7,601 `python`, 4,457 `python3` and 1,103 `html`, which the page runs: 13,161 in all; and 1,122 `glowscript`, 113 `blocks`, 329 `pygame`, 220 `music`, 456 `java` and 98 `R`, which it reads and offers as files only: 2,338 in all). A listed ID has a capture. Whether that capture still holds a lesson is known only when it is read.
- One recovered lesson ran on Skulpt 1.2.0 and printed exactly what CPython printed. That is one lesson.
- Seven real recovered `python` lessons were run through the app outside the repository, four times. The count that finished moved 2, 4, 5, 6: two turtle lessons on the first runner; both Sense HAT lessons after the engine choice and the emulator; one more turtle lesson (colours as integers from 0 to 255) after `python` defaulted to Trinket's fork; and a Processing sketch after archived images got measured limits (3 of 3 images loaded from the latest capture). The seventh stops on its own circular import, and with archived image mode on its 21 images got no image capture from the archive on any attempt. This is one convenience sample of seven lessons and isn't a success rate. No text of those lessons is in the repository.
- A second, separate measurement drew 55 captures at random from the shipped index (40 `python`, 15 `python3`) and ran each in the built runner for 15 seconds with archived images off (build a41aa12, before the fixes of the following change). All 55 held a lesson. `python`: 19 finished, 8 were still running at 15 seconds (sketches and loops), 4 were classed "cannot run here", 6 stopped with a syntax error (five of them Python 2 print statements) and 3 with a `NameError` (one `raw_input`). `python3`: 5 finished, 4 "cannot run here", 4 syntax errors, 1 `NameError`, 1 `NotImplementedError` for `base64`. Three of the 55 are too long for the 8,000-character link.
- The same 55 captures were run again on build fa036f3, with the same method, outside the repository. `python`: 25 finished (19 before), 9 were still running at 15 seconds (8), 4 were classed "cannot run here" (4), 0 stopped with a syntax error (6) and 2 with a `NameError` (3). `python3` didn't change: 5 finished, 4 "cannot run here", 4 syntax errors, 1 `NameError`, 1 `NotImplementedError`. Seven lessons changed: six now finish and one now starts and was still running at 15 seconds. The two remaining `python` `NameError`s are undefined names in the lessons. Three of the four `python3` syntax errors are lessons that begin with a bare web address on line 1 and one has an unfinished assignment, so they are invalid Python as archived. The original seven lessons are unchanged. This is one random sample of 55 captures, measured twice, on one machine. "Finished" means the program ended without an error within 15 seconds. It doesn't mean its output matches what Trinket showed.
- Sixteen original fixture lessons were run on both engines (32 runs; 21 finished normally, 11 failed with the error recorded in `docs/engine-table.json`). These describe the fixtures only.
- Image loads through the archive took 2.5 to 16.9 s each in 27 loads at 1, 3 and 6 at a time (`docs/runtime-fidelity.md`), so the app waits up to 30 s per image attempt.

### What is different from repairing dead links

A link checker or a redirect can point a dead embed at an archived page. That page is a snapshot of a blank player. Afterclass gets the lesson itself back and runs it again. The code runs on Skulpt, the Python-in-the-browser engine, in Trinket's own published fork of it (version 0.11.1.34) for most `python` lessons. Stock Skulpt 1.2.0 runs the lessons where a measurement showed that only it works. The lesson runs inside a sandboxed frame with an opaque origin and a content security policy. The replacement link needs no server, so it works on any static site or in a learning system that accepts an iframe.

### Limits

- <!-- proxy:submission -->
The proxy in `proxy/` is not deployed for this entry, and the page makes no request to it. Every lesson goes through the manual step.
<!-- /proxy:submission -->
- The capture has to be brought by hand (step 3): copy the page source or drop a saved page. The page shows the keys for your browser, reads page source, `.html` and Safari `.webarchive` files, and says what is wrong when you bring something else. An optional desktop bookmark does it in one click. A Chrome or Edge `.mhtml` save leaves the lesson out, and nothing was tested on a phone.
- Trinket's `python3` type ran on a server. How well a browser runtime reproduces such a lesson is unknown, so the page reports it per lesson and never assumes it. Lessons of type `html` run in a sandboxed frame that makes no network request unless each one is allowed (`docs/html-lessons.md`); this was checked on fixtures written for this project, in one browser, and no figure exists for how many of the 1,103 `html` captures show their lesson. An outside look at 10 random `html` captures found a lesson in all 10, with images in 4 and an external host in 1: a look, not a rate. The types `glowscript`, `blocks`, `pygame`, `music`, `java` and `R` are read from the capture and offered as files, labelled as not run here.
- Images that Trinket hosted are gone. The app can ask the Internet Archive for them, but only after the visitor turns that on, and only if the archive kept them. If the first three images all fail on every try, the page stops and asks before trying the rest.
- Seven real lessons were checked, four times on successive builds (6 of 7 finished on the last), and 55 captures drawn at random from the index were run twice (on the first build 19 of 40 `python` and 5 of 15 `python3` finished within 15 seconds, on the build with the fixes 25 and 5). Everything else in the fidelity tables was measured on lessons written for this project.

## 3. How Kiro was used

Everything in the repository was written by Kiro's agent. The only Kiro surface used was Kiro CLI. The answers below come from `docs/kiro-usage.md`, which gives the files and numbers behind each one.

**Kiro CLI.** Fifteen sessions including this one (two were resumed after an outside interruption), each started from a written brief. Kiro didn't commit. Commits were made after each session's results were re-run by hand. After each session the build was also tried outside the repository against real Wayback captures, and the next brief told Kiro what that check saw, without lesson text. The tests Kiro wrote found no defect whose cause was a wrong assumption about real data. The outside checks found all of them.

**Custom agents.** Two agents in `.kiro/agents/`. The fidelity auditor takes a fixture, a capture page or a `.py` file, runs it under both engines in headless Chromium and compares the result with the recorded engine table. The release checker copies the working tree to a temporary folder, then runs install, typecheck, tests, build and the judge path at two screen sizes. Their real outputs are in `docs/kiro/`. Both are thin: the checks are scripts, and the agent adds the comparison and the report format. In one run the auditor wrongly said `dist/` was missing, because its file search skips git-ignored files.

**Agent hooks.** Three hooks in `.kiro/hooks/repo-hooks.json`: one blocks a write that looks like a real Trinket capture, one runs the matching core tests after a save, and one runs the typecheck when the agent stops. The log `.kiro/hooks/hook-runs.log` is tracked as evidence. The guard blocked once, on a deliberate probe. The save hook failed twice, on tests written and run in the same save. The stop hook ran 7 times in a day of 13 sessions, and it didn't fire on a turn that used no tool. In the last sessions most edits went through the shell, which the hooks don't see.

**Spec-driven development, compared with direct briefs.** The spec (`.kiro/specs/embed-resurrection/`) now has 51 requirements and tasks that name the requirement numbers they implement. Both ways of working appear in the history. Spec-first made the later groups of work safer: the requirements for runtime fidelity existed before the code, and the browser checks mirror their numbered criteria. A direct brief was faster for one defect, the extractor fix, which touched 11 files. The spec then had to be corrected as well. A spec doesn't fix a wrong assumption: the extractor was fully specified and still read 0 of 7 real captures. No session was timed, so no claim is made about which way was quicker overall.

**Steering.** Three files in `.kiro/steering/`. The part that mattered most is the section on overclaiming and the hard rules ("Never imply a lesson is recovered when it isn't", no other people's lesson code in the repository). It became a banned-words test over the interface text, a per-lesson fidelity class, a rule that `python3` fidelity is reported as unknown, and a hook that blocks an unmarked capture.

**MCP.** One server, Playwright (`@playwright/mcp`), configured in `.kiro/settings/mcp.json` for headless Chrome and the local address `http://127.0.0.1:4173` only. A Kiro CLI session used it to open the built page, press "Watch a demonstration" and read the state of the frame (`docs/kiro/mcp-session.md`, with a screenshot at 390 x 844). Nothing else in the project needed a second server.

**Property-based testing.** fast-check properties cover the requirements where input is open-ended: reference parsing (requirement 1), index lookup (2), extraction (4), the URL fragment codec (7), batch status counts and the report (9), the proxy allow-list (12), the Sense HAT pixel round trip (17), archived image addresses (19), the fidelity classifier (20) and the verification report (21). The files are in `tests/core/` and `tests/proxy/`.

What it caught: at the checkpoint where the core library was done, none of the properties had produced a counterexample (`docs/pbt-findings.md`). A manual review found a decompression bomb in the fragment decoder, and a size cap and a regression test followed. fast-check didn't find that.

What it missed, and the extractor episode in full: the first extractor passed every property and read 0 of 7 real Wayback captures (five `malformed-json`, two `invalid-shape`). The page shape had been guessed. The extractor decoded HTML entities across the whole object, the generators produced entity-escaped objects, and the round-trip property used the helper's own escaping as its model. All of them were wrong in the same way, so the tests agreed with the code. Only a run on real captures showed it. The fix changed the extractor, the generators, two properties, the truncation check and the spec (`d94f54f`). The generators now follow the captures that were described to us, so they would still miss a feature none of those captures had.

**Kiro powers.** Not used.

## 4. Third-party code and data

| Component | Version | Licence | Use |
| --- | --- | --- | --- |
| Skulpt | 1.2.0 | MIT | Python in the browser, first engine, includes turtle |
| Trinket's Skulpt fork (`trinketapp/skulpt-dist`) | 0.11.1.34 | MIT (declared in its `bower.json`; the repository has no licence file) | Default engine for most `python` lessons |
| processing.sk (`trinketapp/processing.sk`) | 0.0.6 | MIT (declared in its `package.json`) | Processing sketches, used with the fork |
| Processing.js (`trinketapp/processing-js`) | 1.6.6 | MIT | Needed by processing.sk |
| fflate | 0.8.3 | MIT | Compresses the lesson in the replacement link |
| Fraunces | Fontsource 5.3.0 | SIL Open Font License 1.1 | Headings |
| Atkinson Hyperlegible | Fontsource 5.3.0 | SIL Open Font License 1.1 | Text and controls |

The full notices, copyright lines and provenance files are in `THIRD_PARTY_NOTICES.md` and in `app/public/vendor/*/SOURCE.md`. Vite, Vitest, fast-check, Playwright and TypeScript are development tools and aren't shipped.

The Internet Archive's Wayback Machine is the source of every capture. The index lists capture locations only (ID, type, newest capture time before the shutdown, original address, HTTP status), built from the Wayback CDX API with a descriptive User-Agent, at most 2 requests at a time, backoff on HTTP 503 and 504, and a disk cache. At the visitor's request the page links to the capture on web.archive.org, and the visitor opens it. The Internet Archive's terms of use govern that content. An archived lesson belongs to its author, and the person who recovers it is responsible for having the right to reuse it. The page says both, and says that the copy is an archived copy by its original author.

No recovered lesson is in this repository. The index holds locations, the fixtures are lessons written for this project, and a hook blocks a write that looks like a real capture.

## 5. Testing instructions for judges

**Live site:** `<LIVE URL: set LIVE_URL in core/src/product.ts, then run npm run build:docs>`

No account, no install and no API key are needed. A modern desktop or phone browser is enough.

**One-click demonstration (no network):** open the live site and choose "Watch a demonstration". It runs a lesson written for this project through the same steps as a real one (look up, retrieve, extract, run, replacement link) inside the dead frame, and labels itself as a demonstration. It isn't a recovered lesson.

**The real path (needs the archive, about 2 minutes):**

1. Paste `https://trinket.io/embed/python/003d561957` into the box and choose "Look for these embeds". The status should read "recoverable". On 3 December 2026 the capture for this ID held a lesson object; the page can't know that until you read the capture, so a later archive change could show a message instead.
2. Choose "Recover this lesson". Follow the link "Open the archived capture on web.archive.org". In that tab, view the page source, select all and copy.
3. Paste the source into the box on the Afterclass page (or drop the saved file on it). The lesson appears. Choose Run, then copy the replacement link and open it in a new tab to see the lesson run from the link alone.

To see the other statuses, choose "Fill in real example addresses". It adds a second indexed ID (type `python3`; a recovered `python3` lesson gets the note that its fidelity is unknown) and one made-up ID (`deadbeef01`, which gets the "not captured" or "lookup unavailable" wording after the live check).

**Automated checks (from a clone):** `npm ci`, `npm test`, `npm run build`, then `npm run verify:app`, `npm run verify:runtime` and `npm run test:e2e` for the browser checks.
