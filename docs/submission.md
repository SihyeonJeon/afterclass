# Afterclass: text for the Devpost form

Source code (MIT): https://github.com/SihyeonJeon/afterclass

**What a visitor sees on one press.** The first screen holds one button, "Bring back a real worksheet". One press takes the 14 embed addresses of a public worksheet and shows the dead frames coming back one at a time, with the first lesson running in view. The page says how each lesson came back in two stages: stage 1, a capture was found (its date, its address, the files read); stage 2, the lesson ran again (the Python engine and why that one, what ran it, the size of the replacement). Pasting your own embeds is one control further down.

Each section below is ready to paste. Facts and numbers come from files in this repository; the file is named where a judge can check it.

## 1. Name, category and tagline

**Name:** Afterclass

**Category:** Resurrection

**Tagline (117 characters):** Dead Trinket lesson embeds come back as runnable pages, rebuilt from the Internet Archive's Wayback Machine captures.

## 2. Description of features and functionality

### The problem

Trinket (trinket.io) was a browser coding platform used in classrooms for 13 years. It shut down on 31 August 2026. Its own notice says trinkets, courses and assignments are "no longer accessible", and that downloads are gone too. The notice adds that the open source release gives no access to content. Lesson pages, course sites and open textbooks still hold `<iframe>` embeds such as `https://trinket.io/embed/python/007ce36640`, and every one of them is now a blank frame. A GitHub code search on 3 December 2026 found 4,536 public files that still contain `trinket.io/embed/python`.

Existing replacements give a teacher a new editor, or import an export saved before the shutdown. None of them restores an embed from its ID alone.

### Who it is for

Teachers and authors of lesson pages, course sites and open textbooks that still point at Trinket embeds.

### What the visitor does

The first screen holds one button, "Bring back a real worksheet". One press takes the 14 embed addresses of a public Raspberry Pi Foundation Sense HAT worksheet (CC BY-SA 4.0; the repository holds the addresses and the attribution, no lesson text), fetches each capture through the page's fetch proxy one at a time, and shows the dead frames coming back: no signal, then back. The first lesson runs in the big frame without a second press and fills the emulated LED matrix, which is inside the first screen after the press at 1440x810 and at 390x844. A progress bar and a count show the frames coming back, and a line of four steps (Found, Read, Running, Replacement) sits next to the lesson. A card, one press away ("Full card"), says how it came back, in two stages. Stage 1, a capture was found: its date, its address and the files read. Stage 2, the lesson ran again: the Python engine and why that one, the language rules, what ran it (here the Sense HAT emulator) and the size of the replacement. At the end the page shows the worksheet with its dead iframes replaced. Pressing another frame opens another lesson. "Run on both engines" runs one lesson (`89715091e4`) on both Python engines side by side. Under each engine's status one line gives its outcome, so no pane needs scrolling: on stock Skulpt 1.2.0 `Error: TypeError: a float is required (main.py, line 7)`, and on Trinket's fork, which the page chose for it, `Printed: 24`. At 1440x810 both panes sit inside the window, and at 390 px they stack with the same lines on top. "Tilt the board" opens the lesson that reads the board's orientation and moves Yaw in the emulator, which lights a different pixel (emulated values). If the proxy or the archive fails for the first embed, the page says so, runs the bundled demonstration and says which one is showing. For one's own embeds:

1. Choose "Paste your own embeds", then paste a dead embed address, a bare Trinket ID, or a whole page of HTML or Markdown with several embeds.
2. Choose "Look for these embeds". Each embed gets exactly one status: recoverable, not captured, or lookup unavailable. The page checks an index of Wayback captures that ships with it (15,499 embed IDs). For an ID that isn't in the index it asks `archive.org/wayback/available`, the only third-party request the page makes before a lesson is recovered.
3. For a recoverable embed, choose "Recover this lesson". The published page asks its fetch proxy for the capture, because the archive sends no CORS headers and a browser page can't read it directly. A pasted worksheet with several embeds also offers "Recover all", which works through them one at a time and ends with each original address mapped to its replacement, plus the pasted document with the dead iframes replaced. If the proxy fails for a lesson, the page says why and shows the manual step: a link to the capture on web.archive.org, which the visitor opens in a new tab, copies the page source from and pastes into the box (or drops the saved file on it).
4. The page reads the lesson out of the capture as text. It never runs or displays the archived page. A Python lesson then appears with an editor, a Run button, a text output pane and a turtle canvas. An `html` lesson appears with the same editor, a Refresh button and the page in a sandboxed frame. A lesson of another type is shown as read-only files with its source and offered as a zip.
5. Copy the replacement: a link, or an iframe snippet, to this app's static runner page. The lesson's code is compressed into the part of the address after the `#`, so the link needs no server and no account.

### What the visitor gets

- The lesson running again in the browser, with its code visible and editable.
- A replacement link or iframe for the place where the dead embed was.
- The source of the lesson on screen: the capture date, a link to the Wayback capture, and the statement that this is an archived copy by its original author.
- A fidelity class for that lesson (runs here, runs with notes, can't run here) with the reason.

### What the page says when a lesson can't come back

For each embed the page reports what it found for that embed. "Not captured" means this app found no capture, and the note adds that the live check misses captures whose address had a query string such as `?toggleCode=true`. It never says that no archived copy exists. "Lookup unavailable" means the index or the live check failed, so the embed wasn't checked. A capture page that has no lesson object, is cut short or belongs to a different embed is named as such, and nothing is run or produced for it. A lesson that needs something no engine here provides (for example a server-side type) gets the class "can't run here", with the cause named and its files shown read-only.

### Measured numbers and their scope

Two kinds of figure, kept apart. **Reproduced here** means a script in this repository gives it (the script is named). **Outside observation** means it was taken on real lessons that aren't stored here, so no script here can repeat it. Each states its scope. None is a rate for all lessons.

Reproduced here:

- The index lists 15,499 embed IDs with a capture before the shutdown (7,601 `python`, 4,457 `python3` and 1,103 `html`, which the page runs: 13,161 in all; and 1,122 `glowscript`, 113 `blocks`, 329 `pygame`, 220 `music`, 456 `java` and 98 `R`, which it reads and offers as files only: 2,338 in all). Source: `app/public/index/manifest.json`, `npm run build:index`. A listed ID has a capture. Whether that capture still holds a lesson is known only when it is read.
- Sixteen original fixture lessons were run on both engines (32 runs; 21 finished normally, 11 failed with the error recorded in `docs/engine-table.json`). Source: `npm run verify:runtime`. These describe the fixtures only.
- Image loads through the archive took 2.5 to 16.9 s each in 27 loads at 1, 3 and 6 at a time (`docs/runtime-fidelity.md`, `tests/e2e/archive-timing.ts`), so the app waits up to 30 s per image attempt.
- The first screen (`npm run verify:first-run`, 4 December 2026, one run, headless Chromium, the deployed Worker and the live archive): 74 words visible at 1440x810 and 54 at 390x844 before any action, against 227 and 106 on the earlier first screen (measured with the same counter on a build of the earlier page). One press, 1 action, to a recovered lesson running, against 3 before; 1.5 s from load at 1440x810 and 1.4 s at 390x844 (the Worker had the first capture cached; an uncached capture adds the archive's 4 to 8 s). All 14 frames came back in that run. The same script runs lesson `89715091e4` on both engines and reads each engine's outcome line under its status (TypeError on stock, `Printed: 24` on the fork), checks that both whole panes are inside the window at 1440x810 and stacked with the lines on top at 390x844, checks that the console shows no permissions-policy message, presses "Tilt the board" and finds a new lit pixel at Yaw 90 and at Yaw 200, measures that the whole LED matrix (and, at 1440x810, the joystick) is inside the viewport after the press, that the strip of the two stages is in view and that lit pixels appear within 10 s, and with the proxy refused it shows the bundled demonstration and the sentence naming it.
- The deployed proxy, one run on 3 December 2026 (`npm run verify:deployed`): 14 `python` embeds drawn with a fixed seed from the shipped index, "Recover all" in headless Chromium. 14 read, 0 failed, 96 seconds. The only requests outside the page's own origin were 14 to the Worker, all answered 200, all cache misses on the Worker. An address outside the archive and an archived-image address each answered 403 when sent to the Worker directly. The Worker answered `Access-Control-Allow-Origin: *`. A second run a few minutes later was answered from the Worker's one-day cache (14 hits, 27 seconds). The script doesn't run the lessons in the Runner, and the cache and the archive's speed change the time.

Outside observations:

- An outside run on the published page, one load, 1440x810, headless Chromium: one press brought 14 of 14 frames back in 27 s with the first lesson running. "Tilt the board" moved the lit pixel at Yaw 90 and 200. "Run on both engines" showed "error" under Skulpt 1.2.0 and "finished" under Trinket's fork. That run also showed one console message, a permissions-policy violation for focus without a press. It came from the stock engine's runner, which focused the flagged line after an error; the runner now moves focus only after a press in its frame. The run was on the build before that change and before the outcome lines; one run, one machine, no script here repeats it.
- One sample, one observation: of 60 embed IDs sampled from public GitHub files, the archive answered for 41, and 9 of those 41 had a usable capture (HTTP 200 with the lesson object). The 41 aren't a random sample, and the figure says nothing about embeds in general. How many of the 4,536 files point to distinct embeds, and how many of those are captured, is unknown.
- One public worksheet (CC BY-SA 4.0), 14 embeds, Chromium, one run, taken by the maintainer on the build before the published address existed: "Recover all" read 14 of 14 with 0 failed in about 75 seconds. The only responses from outside the page's origin were 14 answers from the Worker, all 200. In the Runner 10 of the 14 finished and 4 are display or sensor loops that keep running by design; none stopped with an error (before the Sense HAT work the same worksheet gave 9 finished, 2 loops and 3 stopped on `get_orientation`). At 1280x800 the code, Run and Stop and the LED matrix were in one screen. A request to the Worker for an address outside the archive answered 403. The Runner part wasn't repeated on the current build. "Finished" means the program ended without an error, not that its output matches Trinket's.
- The published site, one run, headless Chromium, taken by the maintainer: a document with 14 embeds from a public worksheet gave 14 rows, and "Recover all" ended with "14 read, 0 failed" 31 seconds after the page load (the Worker had these captures cached). One lesson was opened and ran. The only answers from outside the site's origin were 15 from the Worker, all 200, and the console showed no error. Scope: one run, one worksheet, one lesson opened; the other 13 weren't run, and no script here repeats it. `npm run verify:published` is a smaller check that anyone can run: it loads the published address and confirms the proxy is configured, with no request outside the origin and no console error.
- One recovered lesson ran on Skulpt 1.2.0 and printed exactly what CPython printed. That is one lesson.
- Seven real recovered `python` lessons were run through the app four times, once per build. The count that finished moved 2, 4, 5, 6: two turtle lessons on the first runner; both Sense HAT lessons after the engine choice and the emulator; one more turtle lesson (colours as integers from 0 to 255) after `python` defaulted to Trinket's fork; and a Processing sketch after archived images got measured limits (3 of 3 images loaded from the latest capture). The seventh stops on its own circular import, and with archived image mode on its 21 images got no image capture from the archive on any attempt. This is one convenience sample of seven lessons and isn't a success rate.
- A second, separate measurement drew 55 captures at random from the shipped index (40 `python`, 15 `python3`) and ran each in the built runner for 15 seconds with archived images off, on one machine, twice: before and after a set of fixes. All 55 held a lesson. `python`, before: 19 finished, 8 were still running at 15 seconds (sketches and loops), 4 were classed "can't run here", 6 stopped with a syntax error (five of them Python 2 print statements) and 3 with a `NameError` (one `raw_input`). `python`, after: 25 finished, 9 still running, 4 "can't run here", 0 syntax errors and 2 `NameError`s, which are undefined names in the lessons. `python3` didn't change: 5 finished, 4 "can't run here", 4 syntax errors (three lessons that begin with a bare web address on line 1, one with an unfinished assignment, so invalid Python as archived), 1 `NameError`, 1 `NotImplementedError` for `base64`. Three of the 55 are too long for the 8,000-character link. "Finished" means the program ended without an error within 15 seconds. It doesn't mean its output matches what Trinket showed.
- An outside look at 10 random `html` captures found a lesson in all 10, with images in 4 and an external host in 1: a look, not a rate.

No text of any of those lessons is in the repository.

### What is different from repairing dead links

A link checker or a redirect can point a dead embed at an archived page. That page is a snapshot of a blank player. Afterclass gets the lesson itself back and runs it again. The code runs on Skulpt, the Python-in-the-browser engine, in Trinket's own published fork of it (version 0.11.1.34) for most `python` lessons. Stock Skulpt 1.2.0 runs the lessons where a measurement showed that only it works. The lesson runs inside a sandboxed frame with an opaque origin and a content security policy. The replacement link needs no server, so it works on any static site or in a learning system that accepts an iframe.

### Limits

- <!-- proxy:submission -->
The fetch proxy in `proxy/` is deployed at https://afterclass-proxy.ops-a0b.workers.dev and the published site uses it, so a recoverable lesson needs no copying by hand when the proxy answers. A lesson the proxy can't deliver falls back to the manual step, and the manual step stays available for every lesson.
<!-- /proxy:submission -->
- The proxy is a dependency. When it fails for a lesson, the capture has to be brought by hand (step 3): copy the page source or drop a saved page. The page shows the keys for your browser, reads page source, `.html` and Safari `.webarchive` files, and says what is wrong when you bring something else. An optional desktop bookmark does it in one click. A Chrome or Edge `.mhtml` save leaves the lesson out, and nothing was tested on a phone.
- Trinket's `python3` type ran on a server. How well a browser runtime reproduces such a lesson is unknown, so the page reports it per lesson and never assumes it. Lessons of type `html` run in a sandboxed frame that makes no network request unless each one is allowed (`docs/html-lessons.md`); this was checked on fixtures written for this project, in one browser, and no figure exists for how many `html` captures show their lesson. An outside look at 10 random `html` captures found a lesson in all 10, with images in 4 and an external host in 1: a look, not a rate. The types `glowscript`, `blocks`, `pygame`, `music`, `java` and `R` are read from the capture and offered as files, labelled as not run here.
- Images that Trinket hosted are gone. The app can ask the Internet Archive for them, but only after the visitor turns that on, and only if the archive kept them. If the first three images all fail on every try, the page stops and asks before trying the rest.
- Seven real lessons were checked, four times on successive builds (6 of 7 finished on the last), and 55 captures drawn at random from the index were run twice (before the fixes 19 of 40 `python` and 5 of 15 `python3` finished within 15 seconds, after them 25 and 5). Everything else in the fidelity tables was measured on lessons written for this project.
- The Worker's code stores nothing and logs nothing, and holds the caller's IP address in memory as the key of its limit of 30 requests a minute. Cloudflare runs it and has its own logs, which that code can't speak for. The deployed Worker answers `Access-Control-Allow-Origin: *`, so any site's page may call it (`proxy/README.md`).

## 3. How Kiro was used

Everything in the repository was written by Kiro's agent. The only Kiro surface used was Kiro CLI. The answers below come from `docs/kiro-usage.md`, which gives the files and numbers behind each one.

**Kiro CLI.** Every session started from a written brief, and some were resumed after an outside interruption. Kiro didn't commit. Commits were made after each session's results were re-run by hand. After each session the build was also tried outside the repository against real Wayback captures, and the next brief told Kiro what that check saw, without lesson text. The tests Kiro wrote found no defect whose cause was a wrong assumption about real data. The outside checks found all of them.

**Custom agents.** Two agents in `.kiro/agents/`. The fidelity auditor takes a fixture, a capture page or a `.py` file, runs it under both engines in headless Chromium and compares the result with the recorded engine table. The release checker copies the working tree to a temporary folder, then runs install, typecheck, tests, build and the judge path at two screen sizes. Their real outputs are in `docs/kiro/`. Both are thin: the checks are scripts, and the agent adds the comparison and the report format. In one run the auditor wrongly said `dist/` was missing, because its file search skips git-ignored files.

**Agent hooks.** Four hooks in `.kiro/hooks/repo-hooks.json` and a git pre-commit check: one blocks a write that looks like a real Trinket capture, one runs the matching core tests after a save, one runs the typecheck when the agent stops, and one looks at what a shell command changed (flags a capture-like file, runs the related tests). The log `.kiro/hooks/hook-runs.log` is tracked as evidence. The guard blocked once on a deliberate probe, and the save hook failed twice on tests written and run in the same save. The stop hook didn't fire on a turn that used no tool. The shell-aware hook and the pre-commit check exist because in an earlier session most edits went through the shell, which the first hooks don't see (`docs/kiro-hooks.md`).

**Spec-driven development, compared with direct briefs.** The spec (`.kiro/specs/embed-resurrection/`) has numbered requirements, and its tasks name the requirement numbers they implement. Both ways of working appear in the history. Spec-first made the later groups of work safer: the requirements for runtime fidelity existed before the code, and the browser checks mirror their numbered criteria. A direct brief was faster for one defect, the extractor fix, which touched 11 files. The spec then had to be corrected as well. A spec doesn't fix a wrong assumption: the extractor was fully specified and still read 0 of 7 real captures. No session was timed, so no claim is made about which way was quicker overall.

**Steering.** Three files in `.kiro/steering/`. The part that mattered most is the section on overclaiming and the hard rules ("Never imply a lesson is recovered when it isn't", no other people's lesson code in the repository). It became a banned-words test over the interface text, a per-lesson fidelity class, a rule that `python3` fidelity is reported as unknown, and a hook that blocks an unmarked capture.

**MCP.** One server, Playwright (`@playwright/mcp`), configured in `.kiro/settings/mcp.json` for headless Chrome and the local address `http://127.0.0.1:4173` only. A Kiro CLI session used it to open the built page, press "Watch the bundled demonstration" and read the state of the frame (`docs/kiro/mcp-session.md`, with a screenshot at 390 x 844). Nothing else in the project needed a second server.

**Property-based testing.** fast-check properties cover the requirements where input is open-ended: reference parsing (requirement 1), index lookup (2), extraction (4), the URL fragment codec (7), batch status counts and the report (9), the proxy allow-list (12), the Sense HAT pixel round trip (17), archived image addresses (19), the fidelity classifier (20) and the verification report (21). The files are in `tests/core/` and `tests/proxy/`.

What it caught: at the checkpoint where the core library was done, none of the properties had produced a counterexample (`docs/pbt-findings.md`). A manual review found a decompression bomb in the fragment decoder, and a size cap and a regression test followed. fast-check didn't find that.

What it missed, and the extractor episode in full: the first extractor passed every property and read 0 of 7 real Wayback captures (five `malformed-json`, two `invalid-shape`). The page shape had been guessed. The extractor decoded HTML entities across the whole object, the generators produced entity-escaped objects, and the round-trip property used the helper's own escaping as its model. All of them were wrong in the same way, so the tests agreed with the code. Only a run on real captures showed it. The fix changed the extractor, the generators, two properties, the truncation check and the spec. The generators now follow the captures that were described to us, so they would still miss a feature none of those captures had.

**Kiro powers.** Not used.

### What was hard

- **Tests that agreed with a wrong guess.** The extractor, its generators and its properties all assumed the same wrong page shape, so everything passed while 0 of 7 real captures could be read. The same happened with entity-escaped `code` and with 24-character IDs. Only runs on real data found them, so each session ended with an outside check.
- **Saying what was found for each embed, and nothing about embeds in general.** A first brief generalized from one sample of 60 IDs (9 usable) to "most embeds can't be recovered". The sentence reached the steering file, the spec, the page and a test that required it, and it was corrected in all four (`docs/kiro-usage.md`). The page has three statuses and a note on what each does and doesn't mean, so an empty result never reads as a lesson.
- **Running other people's Python in a browser.** The first engine failed lessons that Trinket's own fork runs. The choice of engine, the language flags and the Sense HAT emulator came from measuring fixtures on both.
- **A proxy that holds no lesson and relays nothing else.** It fetches one URL shape, refuses the rest, and its README keeps what the source shows apart from what was seen on the deployed Worker.

### What was learned

- A written brief is also a source of error: three statements in briefs were wrong (the `code` encoding, the default Python flags, the proxy fetching images), and Kiro's reading of the source corrected two of them.
- Hooks help most when they check what the agent did through the shell, not only through its edit tool.
- Sentences in the interface go stale when the build changes: setting the proxy address made the live-check note false, and a test found it.
- A spec fixes what to build, and measurement still decides what is true.

### What is next

These are intentions, not promises, and none is built:

- Find how many of the 4,536 files point to distinct embeds, and how many of those are captured.
- Check `python3` lessons against CPython output, lesson by lesson.
- Run the page on phones, other browsers and screen readers.
- Set `ALLOW_ORIGIN` on the Worker and add a Cloudflare rate limiting rule.
- Read Chrome and Edge `.mhtml` saves, which leave the lesson out today.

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

**Live site:** <!-- live-url -->https://sihyeonjeon.github.io/afterclass/<!-- /live-url -->

No account, no install and no API key are needed. A modern desktop or phone browser is enough.

**One press (needs the archive and the fetch proxy, a few seconds):** open the live site and press "Bring back a real worksheet". Watch the 14 frames come back one by one. The first lesson runs in the big frame, the line above it shows how it came back, and the replacement block and the rewritten worksheet appear at the end. The line above the lesson shows the four steps (found, read, running, replacement), and "Full card" opens the whole card. Press "Run on both engines" to see one real lesson stop on one engine and finish on the other. Press "Tilt the board" and a lit pixel moves round the edge as Yaw changes (emulated values). If the proxy or the archive fails, the page runs the bundled demonstration and says so.

**Bundled demonstration (no network):** open the live site and choose "Watch the bundled demonstration". It runs a lesson written for this project through the same steps as a real one (look up, retrieve, extract, run, replacement link) inside the dead frame, and labels itself as a demonstration. It isn't a recovered lesson.

**The real path (needs the archive and the fetch proxy, about a minute):**

1. Choose "Paste your own embeds", paste `https://trinket.io/embed/python/003d561957` into the box and choose "Look for these embeds". The status should read "recoverable". On 3 December 2026 the capture for this ID held a lesson object; the page can't know that until you read the capture, so a later archive change could show a message instead.
2. Choose "Recover this lesson". The page fetches the capture through its proxy and the lesson appears. Choose Run, then copy the replacement link and open it in a new tab to see the lesson run from the link alone.
3. If the proxy or the archive fails, the panel says why and shows the manual step: follow "Open the archived capture on web.archive.org", view the page source in that tab, select all, copy, and paste it into the box (or drop the saved file on it).

To see the other statuses, choose "Fill in real example addresses". It adds a second indexed ID (type `python3`; a recovered `python3` lesson gets the note that its fidelity is unknown) and one made-up ID (`deadbeef01`, which gets the "not captured" or "lookup unavailable" wording after the live check).

**Automated checks (from a clone):** `npm ci`, `npm test`, `npm run build`, then `npm run verify:app`, `npm run verify:runtime`, `npm run verify:worksheet` and `npm run test:e2e` for the browser checks, `npm run verify:deployed` for the live proxy, `npm run verify:first-run` for the first screen (words, actions, seconds, the orientation lesson and the fallback) and `npm run verify:published` for the published address.
