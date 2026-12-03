# How Kiro was used to build Afterclass

This is written for the hackathon judges. It says what was done with Kiro, what the repository shows about it,
and what didn't work. Each number names the command or file it comes from. Where a fact comes only from the record
of the sessions I was given, and not from a file in this repository, the text says so. It has no session count and no
commit list on purpose: both change with every session, and `git log` is the record.

## The short version

- The whole repository was written by Kiro's agent through the Kiro CLI: steering, spec, code, tests, hooks and
  docs. Every session started from a written brief, with nothing hand edited. Some sessions were killed from outside
  and resumed. Kiro didn't commit. The maintainer committed after re-running the results (`npm test`, typecheck, build).
- Steering first (`product.md`, `tech.md`, `structure.md`), then the spec in spec mode (requirements, then design with
  correctness properties, then tasks). Later groups of requirements were added to the same spec before each
  implementation.
- After each session the build was checked outside the repository against real Wayback captures that aren't in the
  tree. The next brief gave Kiro the observed result without lesson text. This is where most of the real defects came
  from, and none of them were found by the test suites.
- Hooks, two custom agents and one MCP server exist. Their real output is in `docs/kiro/` and `.kiro/hooks/hook-runs.log`.

## What the repository shows, in numbers

Each row can be recomputed with the command in the last column, run from the repository root.

| What | Number | Command |
| --- | --- | --- |
| Spec requirements | 61 | `grep -c '^### Requirement' .kiro/specs/embed-resurrection/requirements.md` |
| Correctness properties in the design | 33 | `grep -c '^### Property' .kiro/specs/embed-resurrection/design.md` |
| Numbered sub-tasks in the task list | 251 | `grep -c '^\s*- \[.\] [0-9]*\.[0-9]* ' .kiro/specs/embed-resurrection/tasks.md` |
| Tests | 972 in 79 files | `npm test` |
| Browser assertions on the built app | 447 | `npm run verify:app` |
| Browser checks of html lessons and files-only types | 142 | `npm run verify:types` |
| Browser checks of the board and Sense HAT controls | 41 | `npm run verify:board` |
| Browser checks of Recover all (local proxy, fixture archive) | 17 | `npm run verify:worksheet` |
| Browser checks of the first screen (words, actions, seconds, two engines, orientation, fallback; live proxy) | 25 | `npm run verify:first-run` |
| Fidelity fixtures | 16 (32 engine runs) | `npm run verify:runtime`, `docs/engine-table.json` |

## How the conversation with Kiro was structured

1. **Steering.** Three files in `.kiro/steering/`. `product.md` holds the problem, the hard rules ("Never imply a lesson
   is recovered when it isn't", "No other people's lesson code in the repo") and the measured figures with their scope
   (the one sample of 60 sampled, 41 answered, 9 usable, as one observation). `tech.md` holds the stack, the capture adapter design, extraction safety and the
   Internet Archive politeness rules. `structure.md` holds the folder layout and the dependency direction.
2. **Spec.** `requirements.md` (user stories and numbered acceptance criteria), `design.md` (components, correctness
   properties), `tasks.md` (tasks that point at requirement numbers). Runtime fidelity was added to the spec in its own
   commit, with its requirements, before any of its code.
3. **Briefs.** Each session started from a written brief. After the first sessions the brief included an observed
   result from the outside check, for example "the first extractor read 0 of 7 real captures".
4. **Verification between sessions.** The tests Kiro wrote were re-run, then the build was tried on real captures
   outside the tree.

### Episodes

- **The extractor read the wrong page shape.** The first extractor passed its tests and read 0 of 7 real captures
  (`docs/pbt-findings.md`: five returned `malformed-json`, two `invalid-shape`). The page shape had been guessed, and
  every generator was built from the same guess. The session record gives 48 passing tests at that point; no file in
  the repository holds that count. The fix changed the extractor, the generators, two properties and the spec together.
- **Engine choice by measurement.** The same seven real `python` lessons were run through the built Runner after
  each of four builds (`docs/runtime-fidelity.md`, "The same seven lessons, four times"). The count that finished
  moved 2, 4, 5, 6: two turtle lessons on the first runner (stock Skulpt 1.2.0); both Sense HAT lessons after the
  engine choice and the emulator; the turtle lesson that uses colour integers from 0 to 255 after `python` defaulted
  to Trinket's fork; the Processing sketch after archived images got measured limits (3 of 3 images loaded from the
  latest capture). The seventh stops on its own circular import. It is one convenience sample of seven lessons, not a
  rate, and the checks of the middle builds aren't recorded in files, because no lesson text is kept here.
- **A random sample from the index, measured twice.** 55 captures were drawn at random from the shipped index (40
  `python`, 15 `python3`), fetched one at a time and run for 15 seconds with archived images off, outside the repository.
  The first run found Python 2 print statements and `raw_input` (the Runner chose the language flags differently from
  Trinket's `wrapper.js`), `code` not entity-decoded (a wrong statement in the brief, see `docs/pbt-findings.md`), an
  unbounded output pane (1,047,606 characters in 15 seconds) and three lessons too long for a link. After the fixes,
  `python` went from 19 to 25 finished and from 6 syntax errors to none; `python3` didn't change. The numbers and their
  scope are in `README.md`, "Outside observations".
- **HTML lessons (spec first, no spec-task sub-agent).** The requirements, the design and the tasks were written before
  the code, and the code was written in the session itself. Two things in the spec changed after the browser check ran.
  A frame made from `srcdoc`, `data:` or `blob:` inherits the policy of the page that holds it, so the lesson frame had
  to be a real page (measured before the spec was written, and kept as requirement 49.4). The draft of requirement 49.6
  said that a script setting its own frame's address couldn't be stopped. The first run of `npm run verify:types` found
  that the request wasn't made, because the page that holds the frame sets `frame-src 'self'`. A control (the same
  frame held by a page with no `frame-src`) made the request. The requirement, the design and `docs/html-lessons.md`
  were changed to say so. This is measured in one browser.
- **The 100-character asset limit.** The codec dropped every asset address longer than 100 characters, and every real
  address is 133 characters, so no image was ever requested (`docs/fragment-encoding.md`).
- **24-character IDs.** The index build showed 6,021 distinct 24-character IDs that the parser couldn't read. After
  the fix the index went from 9,478 to 15,499 entries (`docs/index-build.md`, "Totals").
- **Archived images.** An outside check found that the archive's nearest capture of an asset can be an HTTP 500 page,
  so the first rule ("nearest to the lesson") was wrong. The runner now tries the latest capture, then the lesson's
  date, then the shutdown date. A later check saw each image request end in `net::ERR_ABORTED` after the archive had
  redirected to a good capture, because the first build gave up on any attempt after 8 s. A probe page
  (`tests/e2e/archive-timing.ts`) loaded 27 public images through the archive at 1, 3 and 6 at a time: 2.5 to 16.9 s
  each, with no clear rise from 1 to 6. The limits became fixed: 30 s per attempt, 45 s per asset, and the Runner asks
  before trying the rest after the first 3 assets fail on every attempt (`docs/runtime-fidelity.md`, "Measured archive
  times"). The probe's first run used invented file names, so most of its requests went to captures that don't exist.
- **A wording pass with a test.** The rules for the text a judge reads (contractions, no negated contrasts, caps on
  qualifiers) are enforced by `tests/app/wording.test.ts` over the documents and the interface strings. No fact or
  number changed when the documents were brought into line.
- **A proxy address, the Sense HAT, the board and the worksheet.** Spec first (requirements 52 to 57). The tests caught
  a stale sentence about the proxy's state in the limits list of `docs/submission.md`, written before an address existed, a missing name
  in the emulator's table (`tests/core/sense-hat-api.test.ts` reads every public name of the fork's `SenseHat` and
  `SenseStick` out of `skulpt-stdlib.js`), and one gap in the proxy: with `ALLOW_ORIGIN` set, another site's browser
  could still make it fetch. The browser found what the tests missed: the Sense HAT fixtures passed under `runProgram`
  but printed tuples in the Runner, because the language rules for `python` make `print(a, b)` a tuple; a sentence
  ending right after an address with a query lost its full stop in the rewritten document; and the orientation
  fields wrapped badly in a screenshot.

### Where Kiro corrected the brief

- It refused the claim that a circular import "also fails in standard Python". It tried three shapes in CPython 3.12
  and recorded that it doesn't fail in every shape (`docs/runtime-fidelity.md`, "Circular import through main";
  requirement 23.4).
- The brief for the language rules said Trinket's default for type `python` was Python 2. Kiro read Trinket's
  `wrapper.js` (trinket-oss revision `1426558f263eafb2a796a00c084d28c0a59f7fd4`, lines 344 to 425) and found the
  default is the Python 3 settings with the print function off. `core/src/language-rules.ts` copies the file's values
  (requirement 44.1).
- The brief said the proxy should fetch the embed pages and archived images the app asks for. The app never asks the
  proxy for an image: the Runner loads archived images with `<img>` after the visitor opts in. The proxy fetches embed
  captures only and refuses an image address (`tests/proxy/reach.test.ts`, requirement 53.1).
- The brief asked for the colour sensor "if present in the fork". It is (`ColourSensor` in `hat.py`), and the fork's
  emulator gets every sensor value from sliders on Trinket's own page, all starting at zero. This emulator's values are
  fixed or follow three orientation fields, and the page labels them as emulated.
- It tightened the lesson-object scan beyond what was asked: only an occurrence of `trinketObject` followed by `=`
  counts (`core/src/extract.ts`).
- It reported its own guess about the capture keys before it was caught (`docs/pbt-findings.md`).

## The session that set the deployed proxy address

The brief said the maintainer had deployed the Worker (address, variable name `VITE_PROXY_URL`, an outside check of 14
embeds from a public worksheet) and asked for: the variable name in the workflow and its check, the address in
`core/src/product.ts`, regenerated documents, a statement of what the Worker does and keeps, the outside check
as a labelled observation, a judge's read of three documents, and this section. The work followed the spec:
requirement 58, a design section and tasks 74 and 75 were written before the code, and requirement 52.1 was amended.
No spec-task sub-agent was used.

What the spec and the tests caught:

- **A default parameter hid the state under test.** `checkProxyUrl(value, undefined)` and `resolveProxyUrl(env,
  undefined)` fell back to the constant in `product.ts`, because an explicit `undefined` triggers a default value. Their
  tests had meant "no constant". It stayed hidden while the constant was `undefined`. Setting it made two tests fail
  (`tests/core/proxy-config.test.ts`), and both functions now tell "argument left out" from "argument is undefined".
- **The empty-variable message had become false.** The brief said to keep the empty-value behaviour. An empty variable
  still passes, but `scripts/check-proxy-url.ts` used to say "the build uses the manual step only", and with the constant
  set the build uses the constant. The line now names the address the build will use.
- **No way to build without the proxy.** With the constant set, an empty variable no longer means "no proxy", and four
  browser checks need that build (the "no proxy address" part of `verify:worksheet`, the manual path of `verify:app`
  and the Playwright check). The build value `none` now means it, `npm run build:manual` uses it, and the workflow check
  refuses it so the published site can't be built that way by accident (requirement 58.11).
- **A sentence in the interface had become false.** The note beside the paste box said the live check was the only
  third-party request the page makes. In the published build the page also asks the Worker. The brief didn't mention
  it. The note now names the Worker's origin and says what it receives (requirement 58.10, `tests/app/paste-note.test.ts`).
- **A test now ties the Worker's README to its source.** `tests/proxy/readme-numbers.test.ts` compares the numbers in
  `proxy/README.md` (30 requests a minute, 2 in flight, 3 attempts, 3 redirects, a day of cache, 2 MB) with the exported
  constants, and scans `handler.ts` and `worker.ts` for console, storage and cookie calls.
- **A test for the stale-text rule.** `tests/app/proxy-docs.test.ts` now fails when `README.md`, `docs/submission.md` or
  this file holds a commit identifier or a count of sessions or commits, when the live address in `docs/submission.md`
  differs from `LIVE_URL`, or when the index total in it differs from the manifest. Writing the new text of this file
  made the commit-identifier rule fail on the old text, which is how the old text was found.

Where Kiro corrected the brief, or the source and the brief disagreed:

- **"Says it stores nothing about visitors if the source shows that".** The source doesn't show nothing. `worker.ts`
  hands the `CF-Connecting-IP` header to the rate limiter, which keeps the address in a `Map` in the instance's memory
  with a window start and a count. No code stores or logs it, and the cache key is the capture address. Cloudflare's
  own logs are outside the code, and one of its response headers (`report-to`) was visible on 3 December 2026.
  `proxy/README.md` says all three.
- **`ALLOW_ORIGIN`.** The Worker README advises setting it. The deployed Worker answers `Access-Control-Allow-Origin: *`,
  which means it isn't set. That is an observation of a response header, not something the source shows, and the
  documents say so with the date.
- **The two numbers for "about 75 s".** `npm run verify:deployed` read a different 14 embeds (a seeded draw from the
  index) in 96 s. The two runs differ in worksheet, time and archive load, and a third run, a few minutes after the
  second, took 27 s because the Worker answered all 14 from its cache. None contradicts another, and the README keeps
  the outside check and the script in separate lists.
- **A claim I couldn't reproduce.** The outside check's Runner results (10 of 14 finished, 4 loops, no error stop,
  matrix in one screen at 1280x800) need that worksheet. Its lessons aren't stored here, so only the proxy half
  (reads, failures, origins, 403) has a script. The Runner half stays an outside observation.
- **Commit identifiers and counts in the judge documents.** The old texts named builds by commit and counted sessions.
  They were removed, with the measurement text reworded to "before" and "after" the fixes.

What I ran, and what the numbers were, is in the next list. Each command ran after the last edit that could affect it
(`npm run build:docs` before them):

- `npm test`: 941 tests in 76 files, `npm run typecheck`, `npm run build` (the published configuration) and
  `npm run build:manual`: all passed.
- `npm run verify:app` 445 assertions; `npm run verify:inputs` 91; `npm run verify:types` 142 checks;
  `npm run verify:board` 41; `npm run verify:worksheet` 17; `npm run verify:runtime` (the engine table was rewritten
  with one changed millisecond figure in a timing row, and all 51 regression checks passed); `npm run test:e2e` 1 test;
  `npm run check:judge-path` (the demonstration at two sizes, no request outside the server). The browser checks ran on
  `npm run build:manual`, which is the build they were written for.
- `npm run verify:deployed` twice: 14 of 14 read, 0 failed, 96 s with cache misses, then 27 s with 14 cache hits; both
  times the only outside origin was the Worker, and the two direct requests answered 403.
- `scripts/check-proxy-url.ts` by hand with an empty value, the address with and without a trailing slash, another
  address, `none` and a local `http` address: exits 0, 0, 0, 1, 1, 1.
- Not run in that session: `npm run screens`, the release-checker agent, the Pages workflow. The next session ran the first
  two, and the Pages run was reported as succeeded.

Still unverified:

- **The Pages workflow.** `.github/workflows/pages.yml` wasn't run. The check script behind it was run by tests and
  by hand with the values `""`, the address, a different address and `none`.
- **`LIVE_URL` was `undefined` at the end of that session.** The next session set it (below).
- **The Runner on the deployed address.** `npm run verify:deployed` doesn't run lessons. The outside check's 10 of 14
  is for the build before this change.
- **The 429 answer, the Worker's cache hits and its behaviour under load** on the deployed Worker. The 30 a minute limit
  is read from source and tested on the handler, and the limiter is per instance.
- **What Cloudflare keeps.** Outside the code.
- **Whether the steps in `proxy/README.md` reproduce the deployed Worker.** They weren't run from a clean clone.
- **A phone, other browsers and screen readers.** Nothing here was run on them.

## The session that set the live address

The brief gave two facts: the repository is public and the Pages workflow succeeded on the head commit, and an outside
check of the published site (14 embeds from a public worksheet, "14 read, 0 failed" 31 s after load, one lesson opened
and run, 15 answers from outside the origin all 200 from the Worker, no console error). It asked for the live address in
the documents with every link checked, the Worker README brought under the wording rules and test, `npm run screens`,
the release-checker agent, a look at the screenshots through the MCP server, `verify:deployed`, a check of the
published address, a read of three documents against the organizer's submission items, and this section. No
spec-task sub-agent was used and Kiro committed nothing.

What changed:

- `LIVE_URL` is `https://sihyeonjeon.github.io/afterclass/`. `npm run build:docs` wrote the README and
  `docs/submission.md`. Both now also name the repository (https://github.com/SihyeonJeon/afterclass).
- **Links.** Every address in the README and `docs/submission.md` was requested with curl: the site, `runner.html`, the
  repository, `archive.org/wayback/available` and the two example embed pages answered 200. The Worker's root answers
  400, as the source says for a request with no `url`. Two entries are placeholders (`http://127.0.0.1:4173`, the
  capture-URL template). The README has no relative links.
- **`proxy/README.md`.** It had 9 uncontracted negatives and the word "carry". They were reworded, and the file is now in
  the list of documents in `tests/app/wording.test.ts`. Before this it wasn't under the test. No fact in it changed.
- **Screenshots.** `npm run screens` rewrote `docs/screens/`; eight images differ from the committed ones. I looked at
  the first screen at 390 and 1280 px and at the worksheet screen through the Playwright MCP server (served from `dist/`
  on 127.0.0.1:4173). I found no layout fault: the header and the empty frame are readable, the buttons sit below
  the box, and the replacement boxes scroll inside themselves. I didn't open the other screens one by one.
- **Release checker.** It ran in a clean copy: install, typecheck, 942 tests, build and the judge path at two sizes
  all passed, with no request outside the server. It didn't check the live address, other browsers or the real archive,
  and says so.
- **`npm run verify:deployed`:** 14 of 14 read, 0 failed, 27 s, all 14 answered from the Worker's cache; the only outside
  origin was the Worker; the two direct requests answered 403.
- **New: `npm run verify:published`** (`tests/e2e/verify-published.ts`). It opens the published address and checks the
  200, the title, the paste box, that the page names the Worker's address, no request outside the origin and no console
  error. It passed. It recovers nothing and keeps no lesson text.
- The documents label the outside check of the published site as an observation with its scope (one run, one worksheet,
  one lesson opened). The submission text gained "What was hard", "What was learned" and "What is next" for the
  organizer's items.

Still unverified after this session:

- The outside check's own numbers (14 rows, 31 s, one lesson run, 15 answers) come from the brief. Nothing here repeated
  them except the proxy half through `verify:deployed`, on a different set of 14.
- A phone, other browsers and screen readers.
- The Runner on the published build with a real lesson.
- Whether `proxy/README.md` reproduces the deployed Worker from a clean clone.

## The session that replaced the first screen, and the correction it started from

The maintainer opened the published page as someone who had been told nothing and sent feedback: the first screen held
227 words, an empty paste box and a button that played a lesson written for this project, and it said that most
embeds weren't kept. The brief for this session asked for one press that shows a real worksheet coming back, evidence
of the second stage (running the found lesson), a first screen under about 80 words, and a fix for the sentence.

**The correction.** The sentence `most dead embeds cannot be recovered` rests on one observation: 60 IDs from public
GitHub files, 41 answered, 9 usable. The generalization came from the first brief. It went into `product.md`, then
into the spec (the Context, Requirement 26 and the Non-Goals line), then into the page, and then
`tests/app/readme.test.ts` and `tests/e2e/verify-app.ts` required it, so every later session checked that the
sentence was present. A test locked the error in, so nothing flagged it for several sessions. The correction
changed the same places in the opposite direction: steering and spec say the page reports each embed's own state and
states no rate, the sample stays in the README's measured section as one observation with its scope, and
`tests/app/wording.test.ts` and `tests/app/readme.test.ts` now fail when a rate for embeds in general comes back.

**The wording check missed the page.** The allowance of two uncontracted negatives per document came from
Requirement 38 as the first brief wrote it, and the test enforced exactly that, so `were not kept` (not on its
list) and `cannot` passed. The rule is now zero for the page (source and built `dist/index.html`), `README.md`,
`docs/submission.md`, `docs/kiro-usage.md` and every string the app shows, over an extended list. Applying it turned up
about 55 strings in the app, including the fidelity class `cannot run here`, which is now "can't run here" in code,
tests and documents. The test builds the page when `dist/index.html` is missing or older than its sources.

**What was built.** `app/src/ui/first-run.ts` takes the 14 embed addresses of a public Raspberry Pi Foundation Sense
HAT worksheet (`core/src/worksheet-sample.ts`: addresses and attribution only, CC BY-SA 4.0), looks them up in the
shipped index, and drives the existing Recover all queue (one request at a time, 2 s apart). Each embed is a frame
that goes from no signal to back. The first lesson read opens in the first screen's frame and runs without a second
press. A card ("How it came back", `core/src/recovery-facts.ts`) shows two stages: the capture found (date, address,
files read), and the lesson run again (engine and why, language rules, what ran it, replacement size). The paste box
and the counts by type moved behind controls. When the proxy or the archive fails for the first embed the page runs the
bundled demonstration and says which one is showing and why.

**What the brief said that the source corrected.**

- The brief offered "the same lesson on stock Skulpt 1.2.0 and on the fork side by side where one fails and the other
  runs" and said such cases are in the runtime table. They are, but only for fixtures written for this project, and my
  first reading of a single audit (the sparkles loop, the same on both) made me write that no real lesson differs.
  That was wrong, and I found it by running all 14 lessons of the worksheet on both engines in the built Runner
  (`npm run audit:lesson`, 4 December 2026, headless Chromium, one run each). Eleven ended the same way on both
  engines. Two ended differently: lesson `89715091e4` stops on stock Skulpt 1.2.0 with `TypeError: a float is
  required` on `round(temp, 1)` and finishes on the fork printing `24`; lesson `5eae2e7b33` (also `round(x, 1)`)
  stops on stock and loops on the fork. One more finished on both and printed `pitch 0.0 roll 0.0 yaw 0.0` on stock
  and `pitch 0 roll 0 yaw 0` on the fork, so for that lesson the engine the page chose (the fork) prints floats
  less like CPython than the other one. The next session settled it from the sources (below): the fork's own `str.format` prints `0`, the fork is what Trinket named, so the engine choice stays. The
  page now runs `89715091e4` on both engines side by side, each column forced to one engine and showing only what its
  runner reports (`app/src/ui/engine-compare.ts`; `npm run verify:first-run` reads both outputs).
- What I built instead is checked against a real lesson: one lesson of the worksheet lights a pixel according to the
  emulator's Yaw field. `npm run verify:first-run` sets Yaw to 90 and then 200 in the page and compares the lit
  pixels (1, then 2, then 3 lit). The values are emulated, and the page says so.
- The brief said to open the winners' pages through the browser server. The Playwright MCP server of this session
  refused every address (`net::ERR_BLOCKED_BY_CLIENT`, including the published page and local addresses), so I used
  the repository's own Playwright in headless Chromium for every look at the page and read the screenshots. I didn't
  open the winners' pages; the maintainer's notes and screenshots of them were the only evidence of them.
- The notes gave 227 words for the old first screen. My counter (text that is painted and inside the viewport, closed
  `<details>` excluded) gives 227 on a build of the earlier page, so the two counts agree.
- My first build of the new first screen counted 247 words at 1440x810, because the footer and the text of a closed
  `<details>` sat inside the viewport. I shortened the footer and made the counter skip closed `<details>`.

**Numbers, from `npm run verify:first-run` (one run on one machine, 4 December 2026, headless Chromium, the deployed
Worker and the live archive; the Worker had the first capture cached, so an uncached first lesson takes the 4 to 8 s of
a fresh archive fetch on top).**

| Page | Words visible before any action | Actions to a recovered lesson running | Seconds from load |
| --- | --- | --- | --- |
| Before (the earlier first screen), 1440x810 | 227 | 3 (fill in examples, recover, run) | 2.9 |
| Before, 390x844 | 106 | 3 | 1.8 |
| After, 1440x810 | 74 | 1 | 1.5 |
| After, 390x844 | 54 | 1 | 1.4 |

What stays unverified: how a person who knows nothing reads the new first screen (no person was asked); other
browsers; the page on a phone (390 px wide, desktop Chromium only); how the first press behaves when the archive is
slow, other than the 25 s limit that sends the page to the bundled demonstration.

## The session that put the result and its two stages in view

**The brief.** An outside look at the published page (fresh browser, one press, headless Chromium, one load per size)
found five faults: at 1440x810 the lower edge of the LED matrix and the joystick sat under the fold; at 390x844 the code
filled the screen and the matrix was below it; the "How it came back" card wasn't in view at either size; the pointer to
the orientation lesson and the two-engine lesson was a paragraph with two IDs in it; and the running lesson was headed
"3". The session also had to settle the `0.0` / `0` finding.

**Reproduced first.** I built the page and pressed once in the repository's Chromium at both sizes before editing
anything. The screenshots matched the report: the first frame row and the status line took the first 390 px of height,
the lesson frame began below them, and at 390 px the narrow layout put the code ahead of the board. The first scroll
(at the press) also ran before the page had its height, so it stopped short.

**What changed.** The column order in the page is now the order on screen (status, progress, strip, two actions,
result, the 14 frames), the page scrolls again when the first lesson opens, and the runner puts a drawing result (or a
text output) ahead of the code below 44 rem. A strip of four steps (`describeStrip`) is built from the same inputs as the
card, so the replacement size is the card's; "Full card" scrolls to the card. "Tilt the board" needed a new host
command (`tilt`, whole degrees, validated) because the lesson runs in a sandboxed frame with an opaque origin and the
page can't touch its fields. "Run on both engines" reuses the comparison. The heading is built by
`core/src/lesson-title.ts` from the stored title and the ID in the capture address. Progress is a `progress` bar and
"n of 14 back."

**What the check caught in my own work.** `verify:first-run` failed twice for reasons that were mine. The first
version of the tilt check sampled the lit pixels 1.5 s after it saw Yaw 90, but its own polling took about a second per
turn, so Yaw 200 had already been applied; the lit set looked unchanged. A trace (Yaw field and lit cells every 0.5 s)
showed the pixel appears about 1.5 s after the field changes, so the page now waits 3 s between steps and the check
records the lit cells while each Yaw value is on. The "Full card" check measured the card before the smooth scroll had
ended at 390 px; it now waits for the heading to arrive. Neither was a page fault, and the 3 s spacing is a change to
the page that the trace justified.

**The `0.0` / `0` finding.** I fetched lesson `c2009c972b` through the proxy into a temporary file (nothing of it is
kept) and read its code: it prints `"{0}".format(...)` of three readings. The same split appears with no Sense HAT in
the program (`"{0}".format(0.0)` is `0` on the fork and `0.0` on stock; `print(0.0)` is `0.0` on both), so it is the
fork's `str.format`. The fork is the version Trinket's component list names, so the page is faithful and the engine rule
stays; `docs/runtime-fidelity.md` says so and says what stays unverified (no capture of Trinket's own output exists in
the repository).

**What stays unverified.** One headless Chromium on one machine at two sizes; no phone, no other browser, no zoomed
text. The placement depends on the lesson's frame height, so a lesson with a taller board or a different type may not
fit; the check measures the first lesson of the worksheet, and "Tilt the board" and "Run on both engines" at 1440x810
only. The published page showed the earlier layout until this build is deployed, so nothing here was measured on the
published address.

## The most impressive generation

The part I would point to is the link between measurement and code. The engine table (`docs/engine-table.json`) is
written by `npm run verify:runtime` from real browser runs. `tests/core/engine-choice.test.ts` and
`tests/core/fidelity-agreement.test.ts` read that table, so the classifier's predictions (`runs here`, `runs with
notes`, `can't run here`) and the Runner's engine choice fail the unit tests when the browser measurement disagrees.
Both tests failed once when the Runner changed and the table was re-measured (the first build wrote an extra line to
the program output, and the `processing-loadimage` row changed). That is a judgement, not a measured claim.

## Hooks

Four hooks in `.kiro/hooks/repo-hooks.json` and a git pre-commit check, described in `docs/kiro-hooks.md`. The log
`.kiro/hooks/hook-runs.log` is tracked as evidence and grows with every write and shell command; count it with
`awk '{print $2, $4}' .kiro/hooks/hook-runs.log | sort | uniq -c`.

| Hook | Trigger | What it does |
| --- | --- | --- |
| `guard-trinket-capture` | before a write tool | blocks a write that looks like a real capture |
| `test-core-on-save` | after a save in `core/src` or `tests/core` | runs the matching tests |
| `typecheck-on-stop` | when the agent stops | prints `typecheck: PASS` or the error count |
| `after-shell` | after a shell command | compares the tree with its last look, flags a capture-like file, runs the related tests |
| `guard-staged` | git pre-commit | refuses a staged capture-like file |

What they did for the process:

- The guard backs the steering rule that no real lesson may enter the repository. Its one block in the log was a
  deliberate probe in the setup session, so the log shows the guard works, not that it caught an accident.
- Two `test-core-on-save` failures are tests written and run in the same save (`fixture-marker.test.ts`, 1 of 10 failed;
  `engine-choice.test.ts`, 5 of 10 failed). The hook printed the failure to the agent right after the save.
- The Stop hook didn't fire on a turn that used no tool (`docs/kiro-hooks.md`).
- In an earlier session the hooks had almost nothing to act on: its edits went through shell commands and Python scripts,
  which the guard doesn't inspect and which aren't "saves". `after-shell` and `guard-staged` were added for that gap.
  The log from the session that added them shows a baseline line, passes that named the files and tests, three
  failures for shell edits that broke tests (each fixed in the following steps), one `flagged-after-shell` for a probe
  capture written by a shell command, and one `guard-staged` refusal of the same file. The first pass line had
  `tests=no summary` because Vitest wrote colour codes into the pipe, which was fixed in the same session.
- In this session the shell-aware hook ran after most commands. Its log lines are in the file; I haven't summarised
  them, so they are evidence for a reader to open, not a claim.

## Spec-driven work compared with a direct brief

The repository has both. Spec sessions: the first two task groups, the runtime-fidelity work, the html lessons, the
proxy and worksheet group, and this session's requirement 58. Direct-brief sessions: the capture-shape fix and the
hooks. I can't tell every other session apart from git.

What I can say from the files:

- **Traceability.** Every task in `tasks.md` names the requirement numbers it implements. A reader can go from
  "36.3 identity" to the acceptance criteria and to the browser check that tests them. A direct-brief commit has the
  brief's wording in its message and nothing else to follow.
- **A spec doesn't fix a wrong assumption.** The extractor was fully specified and still read 0 of 7 real captures,
  because the spec contained the guessed page shape. What fixed it was the outside check, not the spec. After the fix
  the spec had to be corrected too.
- **Direct briefs were faster for one defect.** The extractor fix touched 11 files. The cost was that the spec was out
  of date until the same commit rewrote it.
- **Spec-first made the later groups safer.** The requirements for runtime fidelity existed before the code, and the
  measurement tables were written against them. A requirement changed after a failing check (the summary line goes to
  the images section, not to the program's output) was changed in the spec first. In this session the spec gained two
  criteria after the first code run (58.10 for the paste-box note, 58.11 for `none`), each from a failure the code
  showed. That is the same pattern.

I didn't time the sessions, so this doesn't claim that one approach was quicker overall.

## Steering

The file that made the most difference, in my reading, is the "Fidelity (don't overclaim)" and "Hard rules" part of
`product.md`. It became code in three places:

1. a banned-words test over the interface text (`tests/app/fidelity-ui.test.ts`, `tests/core/fidelity.test.ts`);
2. the per-lesson fidelity class and the rule that `python3` fidelity is reported as unknown;
3. the hook that blocks an unmarked capture, plus the fixture-marker test.

`structure.md` kept `core/` free of DOM and network code, so the parser, the codec and the identity check
have property tests. `tech.md` fixed the extraction rules (never execute or render archived content) and the
Internet Archive politeness rules, which the build script follows (`docs/index-build.md`). Steering files are updated
when the layout or the rules change; this session changed the line in `structure.md` about the check script's variable.

## Custom agents and MCP, as far as they got

Added only because each does a job that was otherwise done by hand and each leaves a report. Outputs are unedited
except for removed terminal colour codes.

| Piece | File | What it does | Real output |
| --- | --- | --- | --- |
| Fidelity auditor | `.kiro/agents/fidelity-auditor.json` | Takes a fixture name, a capture page or a `.py` file. Runs `npm run audit:lesson`, which predicts the class and runs the lesson under both engines in headless Chromium, then compares with `docs/runtime-fidelity.md` and writes a fixed-format verdict. Read-only. | `docs/kiro/fidelity-audit-turtle-color-form.md`, `docs/kiro/fidelity-audit-python3-lesson.md` |
| Release checker | `.kiro/agents/release-checker.json` | Copies the working tree to a temporary folder, runs `npm ci`, typecheck, tests, build, then `npm run check:judge-path` (opens the demonstration at 1280x800 and 390x844). Deletes the copy. | `docs/kiro/release-check.md` |
| Playwright MCP server | `.kiro/settings/mcp.json` | `@playwright/mcp@0.0.86`, headless system Chrome, only `http://127.0.0.1:4173` allowed. Used from a Kiro CLI session to open the built page, press "Watch the bundled demonstration" and read the frame. | `docs/kiro/mcp-session.md`, `docs/kiro/mcp-demo-frame-390x844.png` |

What they showed:

- Auditor run 1 (`turtle-color-form`): verdict "agrees". Stock engine fails with `ValueError: bad color sequence`, the
  fork finishes, matching the recorded rows. Run 2 (the python3 capture): "agrees" by the rule (class `runs with
  notes`, finished on stock), and it states that python3 fidelity is unknown and that the fork's `SyntaxError` looks
  like the recorded f-string row but that it didn't confirm the match.
- The agents are thin. The checks come from scripts I wrote (`tests/e2e/audit-lesson.ts`, `tests/e2e/judge-path.ts`);
  the agent adds the comparison with the docs and the report format. In run 2 the agent said `dist/` was missing and
  rebuilt it, although it existed (its file search ignores git-ignored files).
- The release checker passed all seven steps on the working tree of its day. It didn't check real captures, other
  browsers or the deployed site, and says so. It was run before this session and wasn't run again in it.
- The MCP session read `data-state` of the frame as `lit`, the "No signal" text as hidden, and the frame top 0.23 px
  above the viewport top. That is a real reading of the built page. The MCP `--allowed-origins` option isn't a security
  boundary (its own help says so); the server only ran against localhost here.

Not done: no second MCP server. Nothing else in this repository needed one.

## What didn't work

- The spec task-execution sub-agent refused to start repeatedly (`child is not ready`) (session
  record). Later sessions, including the latest, implemented the tasks in the session itself.
- Some sessions were killed from outside while running and were resumed with `--resume` (session record).
- The Stop hook didn't fire on a turn that used no tool (`docs/kiro-hooks.md`).
- The tests Kiro wrote couldn't find defects whose cause was a wrong assumption about real data (the page shape, the
  100-character limit, the 24-character IDs). Each was found by running the build against real captures.
- The brief said that single-file `code` is plain text that is left as it is, with no entity decoding. That was wrong: `code` is
  entity-escaped in both variants (62 real captures: 58 arrays, 4 single files, two of them with `&#39;` where Python
  needs quotes). I built the requirement, the code, the generators and a property on the brief's statement, so all of
  them agreed with it. A wider sample found it, and `docs/pbt-findings.md` has the account.

## Limits of what is claimed

<!-- proxy:usage -->
The fetch proxy is deployed at https://afterclass-proxy.ops-a0b.workers.dev and the published site uses it; the manual step is the fallback.
<!-- /proxy:usage -->

Nothing here says how many real lessons run. The measurements on real lessons are the outside observations in
`README.md` (seven lessons, 55 captures, one worksheet of 14, ten `html` captures), each with its scope, and the
archived-image rule rests on one lesson with three assets. Everything else is measured on lessons written for this
project.

## The session that put each engine's outcome at the top of the two-engine view

**The brief.** An outside run on the published page (one load, 1440x810, headless Chromium) brought 14 of 14 frames back
in 27 s with the first lesson running, moved the lit pixel at Yaw 90 and 200, and showed "error" under Skulpt 1.2.0 and
"finished" under the fork. Open: the reason for each outcome sat below the fold of each pane; one console message
("Permissions policy violation: focus-without-user-activation"); the documents still led with the paste box in places; and
`verify:published` was to run against the published build.

**What changed.**

- The runner's status message gained an optional `outcome` (text, cut to 500 characters): the error type, message and
  place on `error`, what the program printed on `finished`. The comparison view shows it in a line right under each
  status ("Error: TypeError: a float is required (main.py, line 7)", "Printed: 24") and the panes are 20 rem tall, so
  both fit in 1440x810 and stack at 390 px. `verify:first-run` checks the line, its position above the pane, the
  window fit at both sizes and the wording.
- **The console message.** I reproduced it in the repository's Chromium by pressing, waiting for all 14 frames and
  pressing "Run on both engines", and logged every `focus()` call with its stack. The caller was `markLine` in the
  stock engine's runner, which focuses the flagged line after an error. A frame the visitor never pressed in can't take
  focus, so the browser logged the violation. The call now happens only when the frame has had a press
  (`navigator.userActivation`); the line is still flagged and selected. The check also found a second fault: the
  editor's tab strip called `scrollIntoView` on the tab, which in Chromium scrolls the page that holds the frame and
  cancelled the page's own scroll to the two-engine view, leaving the panes half below the window. The strip now
  scrolls itself. `verify:first-run` fails on any permissions-policy message.
- The README, the submission and this file now lead with the one press and name the two stages; the paste box is
  described as one control further down. The screenshots under `docs/screens/` were regenerated; the first screen
  there was already the one-press page.

What stays unverified: the outside run was on the build before this change, so the fix is checked in the repository's
Chromium only, not on the published page, until the change is committed and deployed.
