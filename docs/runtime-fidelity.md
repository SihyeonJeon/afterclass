# Runtime fidelity

What the in-browser Python runtime does and does not run, measured. Every number here
describes the original fixtures written for this project under `tests/fixtures/runtime/`.
**Fixture results describe the fixtures only.** They do not show that any real lesson runs
or prints what it printed on Trinket.

## One outside check (not a rate)

Before this work, one check outside the repository ran seven real recovered `python`
lessons on stock Skulpt 1.2.0 in headless Chromium. Two finished with a turtle canvas.
One drew, then failed with `ValueError: bad color sequence`, and ran to the end on
Trinket's own Skulpt fork. One failed with `TypeError: addshape() takes 1 positional
argument but 2 were given`. One failed with `Processing module: Canvas element not
specified`. Two failed with `ImportError: No module named sense_hat`. That is one check on
seven lessons. It is not a rate for all lessons and no lesson text from it is in this
repository.

## How the engines were measured

`npm run verify:runtime` serves a minimal page (`tests/e2e/harness/`) from a local static
server, opens it in headless Chromium once per fixture and engine, runs the fixture's
`main.py`, and records one result: *finished normally*, *finished with a failure* (with
error type and message), or *did not finish* (15 s limit). Both engines get the same
configuration the Runner uses: Python 3 language flag, `Sk.read` over the lesson files,
`Sk.inBrowser = false`, `yieldLimit` 100 ms. The raw rows are in `docs/engine-table.json`.

- **Stock engine**: Skulpt 1.2.0, `app/public/vendor/skulpt/`.
- **Fork engine**: `trinketapp/skulpt-dist` 0.11.1.34 (revision
  `6318612cb356ba254301af9230004f109818e45b`), plus `trinketapp/processing.sk` (revision
  `c4d757e39d6128339a421b4b5d26c4d0323923ae`) and `trinketapp/processing-js` (revision
  `e21ddde47d93b4e7f49846d88112ba80cc545e99`), which processing.sk needs.

## Engine_Table

<!-- engine-table:start -->
| Fixture | Engine | Engine version | Observed result | Run date |
| --- | --- | --- | --- | --- |
| turtle-color-form | stock | Skulpt 1.2.0 | finished with a failure: ValueError: bad color sequence | 2026-12-03 |
| turtle-color-form | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| addshape-image | stock | Skulpt 1.2.0 | finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given | 2026-12-03 |
| addshape-image | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| turtle-handlers | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| turtle-handlers | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| processing-sketch | stock | Skulpt 1.2.0 | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') | 2026-12-03 |
| processing-sketch | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| emoji-print | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| emoji-print | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| sensehat-basic | stock | Skulpt 1.2.0 | finished with a failure: ImportError: No module named sense_hat | 2026-12-03 |
| sensehat-basic | fork | trinketapp/skulpt-dist 0.11.1.34 | finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name') | 2026-12-03 |

Fixtures run: 12. Finished normally: 7. Finished with a failure: 5. Did not finish: 0. Not run: 0.

Side measurements that explain rows above (same harness, one setting changed):

- emoji-print / stock, Python 2 language flag (Sk.python2): finished normally
- emoji-print / fork, Python 2 language flag (Sk.python2): finished with a failure: SyntaxError: invalid string (possibly contains a unicode character)
- sensehat-basic / fork, yieldLimit disabled (null): finished normally
- processing-sketch / stock, no canvas container (Sk.canvas unset): finished with a failure: ExternalError: Error: Processing module: Canvas element not specified
<!-- engine-table:end -->

## Runner rows and predicted fidelity class

Each fixture run once through the built Runner, which picks its own engine and registers the
Sense HAT emulator and the Processing canvas. The predicted class comes from
`classifyLessonFidelity`. `tests/core/fidelity-agreement.test.ts` fails when a prediction and
an observed result disagree.

<!-- runner-table:start -->
| Fixture | Engine the Runner used | Predicted class | Observed result | Run date |
| --- | --- | --- | --- | --- |
| turtle-color-form | trinketapp/skulpt-dist 0.11.1.34 | runs | finished normally | 2026-12-03 |
| addshape-image | trinketapp/skulpt-dist 0.11.1.34 | runs | finished normally | 2026-12-03 |
| turtle-handlers | Skulpt 1.2.0 | runs | finished normally | 2026-12-03 |
| processing-sketch | trinketapp/skulpt-dist 0.11.1.34 | runs | finished normally | 2026-12-03 |
| emoji-print | Skulpt 1.2.0 | runs | finished normally | 2026-12-03 |
| sensehat-basic | Skulpt 1.2.0 | runs with notes | finished normally | 2026-12-03 |

Fixtures run: 6. Finished normally: 6. Finished with a failure: 0. Did not finish: 0. Not run: 0.
<!-- runner-table:end -->

## Engine choice per fixture

<!-- engine-choice:start -->
- **turtle-color-form** (turtle-color-int-form): Runner uses the **fork** engine. turtle-color-form: stock failed (ValueError: bad color sequence), fork finished normally. Engine_Table rows: turtle-color-form/stock: finished with a failure: ValueError: bad color sequence; turtle-color-form/fork: finished normally.
- **addshape-image** (addshape-image): Runner uses the **fork** engine. addshape-image: stock failed (TypeError, addshape() argument count), fork finished normally. Engine_Table rows: addshape-image/stock: finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given; addshape-image/fork: finished normally.
- **processing-sketch** (processing-module): Runner uses the **fork** engine. processing-sketch: stock failed (ExternalError), fork finished normally. Engine_Table rows: processing-sketch/stock: finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger'); processing-sketch/fork: finished normally.
- **turtle-handlers** (turtle-handlers): Runner uses the **stock** engine. turtle-handlers: both engines finished normally, so the default engine is kept. Engine_Table rows: turtle-handlers/stock: finished normally; turtle-handlers/fork: finished normally.
- **emoji-print** (emoji-literal): Runner uses the **stock** engine. emoji-print: both engines finished normally under the Runner's language flag. Under the Python 2 flag the fork failed (SyntaxError) and stock finished normally, so stock is kept. Engine_Table rows: emoji-print/stock: finished normally; emoji-print/fork: finished normally.
- **sensehat-basic** (sense-hat-module): Runner uses the **stock** engine. sensehat-basic: neither engine's own sense_hat ran in the Runner's configuration (stock ImportError, fork ExternalError), so the Runner's emulator is registered with the default engine. Engine_Table rows: sensehat-basic/stock: finished with a failure: ImportError: No module named sense_hat; sensehat-basic/fork: finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name').
<!-- engine-choice:end -->

## Regression checks per shipped engine

Original lessons run through the built Runner (sandboxed iframe, different origin) once
under each engine. The fork run adds one line that only the fork runs, which makes the
Runner pick it. Written by `npm run verify:runtime`.

<!-- regression:start -->
| Check | Engine | Result |
| --- | --- | --- |
| imports between lesson files | stock | passed |
| runner uses the stock engine (Skulpt 1.2.0) | stock | passed |
| sandbox attribute is allow-scripts only | stock | passed |
| runner has an opaque origin and cannot read its parent | stock | passed |
| no third-party requests by default | stock | passed |
| open() of a lesson file | stock | passed |
| input() prompting | stock | passed |
| Stop within 2000 ms (measured 206 ms) | stock | passed |
| imports between lesson files | fork | passed |
| runner uses the fork engine (Trinket's Skulpt fork 0.11.1.34 (skulpt-dist)) | fork | passed |
| sandbox attribute is allow-scripts only | fork | passed |
| runner has an opaque origin and cannot read its parent | fork | passed |
| no third-party requests by default | fork | passed |
| open() of a lesson file | fork | passed |
| input() prompting | fork | passed |
| Stop within 2000 ms (measured 204 ms) | fork | passed |
| processing: canvas created inside the sandboxed Runner | fork | passed |
| processing: Stop ends the draw loop within 2000 ms (measured 2 ms) | fork | passed |
| archived images: mode starts off and no request goes to web.archive.org or an asset address | fork | passed |
| archived images: after opt-in the image is requested as web.archive.org/web/<timestamp>im_/<asset address> | fork | passed |
| archived images: a failed image is named in the output and the program continues | fork | passed |
| archived images: a link that records the mode opens with it on, and the control to turn it off is shown | fork | passed |
<!-- regression:end -->

## Sense HAT emulator

Neither engine's own `sense_hat` ran in the Runner (see the `sensehat-basic` rows). The
Runner therefore registers its own small module, `app/src/runner/sense-hat.ts`, with
whichever engine runs the lesson. It is not Trinket's emulator.

Supported calls (exact list, `SUPPORTED_CALLS` in the source):
`SenseHat()`, `clear`, `set_pixel`, `get_pixel`, `set_pixels`, `get_pixels`,
`show_message`, `show_letter`, `get_temperature`, `get_temperature_from_pressure`,
`get_humidity`, `get_pressure`.

Behaviour:

- Sensor readings are fixed and identical on every run: `get_temperature` 25.0,
  `get_temperature_from_pressure` 24.0, `get_humidity` 45.0, `get_pressure` 1013.0. They
  are labelled "emulated values" next to the matrix and next to each reading.
- `show_message` and `show_letter` are accepted and shown as a text label. They are not
  scrolled or drawn on the LEDs.
- Any other attribute of the `SenseHat` object (for example `get_accelerometer`, `stick`)
  raises `AttributeError` and returns no value. The name is written to the output pane, to
  the line under the matrix, and, when the source scan finds it, listed before the run.
  The scan is best effort (it follows names assigned from `SenseHat()`).
- The 8x8 matrix is 64 `div` elements next to the output pane; colours are set by property
  assignment. No `innerHTML`.
- If the engine has no builtin file table, the module is not registered and the lesson gets
  the ordinary import error.

Measured with both engines in the real Runner: the `sensehat-basic` fixture finished
normally under the stock engine and under the fork (one run each, 2026-12-03). In the raw
harness the fork's own module failed with the Runner's 100 ms yield setting and ran with
yielding turned off, so it was not used.

## Processing sketches

Observed results of the `processing-sketch` fixture (also in the Engine_Table above):

- Stock engine: finished with a failure, `ExternalError: TypeError: Cannot set properties of
  undefined (setting 'logger')`. With no canvas container configured it fails earlier with
  `Processing module: Canvas element not specified`, the message seen in the outside check.
- Fork engine with processing.sk and Processing.js: finished normally (3 frames drawn, then
  `exit()` ended the sketch and the program).

How the Runner provides the canvas: `runner.html` contains an empty `#processing`
container before any program starts. Before a run of a lesson that imports `processing`,
the Runner sets `Sk.canvas = "processing"`; processing.sk creates its `<canvas>` inside
that container, inside the sandboxed frame. A lesson that imports `processing` selects the
fork engine, the only one that provides the module.

Stop: the Runner calls `exit()` on the running Processing instance, which ends the draw
loop and returns control to the program, and the run is reported as stopped. A sketch that
never ends by itself (`setup`, `draw`, a mouse handler and `run()`) was stopped in 2 ms in
one run (regression check in the table above). The host's iframe reload remains the hard
stop.

What is not verified: mouse handlers were defined in the fixtures but no mouse event was
sent, so their behaviour in the Runner is not measured. Only the 2D renderer was used.

## Archived image assets (opt-in, off by default)

Lessons that used uploaded images list them in the capture's `assets` with Trinket's own
address, which is offline. The extractor returns each asset's name and address as written and
never requests it.

- The Runner starts with archived image mode **off**. While it is off, the page sends no
  request to `web.archive.org` or to any asset address (checked in the browser: see the
  regression table).
- The control labelled "load archived images from web.archive.org" turns the mode on for the
  current lesson. At the next Run, each asset the lesson's source mentions by name is loaded
  as an image from `https://web.archive.org/web/<capture timestamp>im_/<asset address>` and
  handed to the engine as the turtle `assets` table. An image that fails to load is named in
  the output pane, a blank 1x1 image replaces it, and the program continues.
- A replacement link records the mode only if the teacher ticked the box in the replacement
  panel. A runner opened from such a link shows the mode as on, shows the control to turn it
  off, and loads nothing until Run is pressed. If the asset addresses make the link longer
  than the limit, the panel reports both lengths and offers the link without addresses and
  with the mode off. Added length is measured in `docs/fragment-encoding.md`.
- Availability text in the app ("archived copy available", "no archived copy found",
  "availability unknown") is computed from index data already loaded. The index built today
  has records for embed captures only, none for assets, so every asset currently reads
  "availability unknown". Nothing is requested to find out.
- Which engine: turtle `addshape` raised a `TypeError` under the stock engine for both the
  one-argument and two-argument forms (side measurement, 2026-12-03) and ran under the fork.
  A lesson that calls `addshape` therefore uses the fork. Image loading through the `image`
  module goes through `Sk.imageProxy`; the Runner points it at the archived copy only while
  the mode is on and otherwise at an address that fails without a request. That path was
  not exercised in the browser.
- Not verified: how many real assets have an Internet Archive image capture. No real asset
  was requested in any test; the browser checks answer `web.archive.org` requests locally
  with a 1x1 GIF.

### Content Security Policy trade-off

`runner.html` carries a static policy: `img-src 'self' data: https://web.archive.org` and no
other new origin (`buildRunnerCsp` in `app/csp.ts`, unit tested). A meta policy cannot depend
on the visitor's choice, so the browser permits images from `web.archive.org` whether or not
the mode is on. What stops the page requesting them while the mode is off is application
code (the Runner never creates an image element for an asset unless the mode is on). The
control's description text says this. The policy does not allow any asset origin, so an
asset address itself can never be loaded directly.

## Fidelity classes

`classifyLessonFidelity` (`core/src/fidelity.ts`) gives each lesson exactly one class:

- **runs**: no construct or module recorded as unsupported, no assets, language `python`.
- **runs with notes**: the lesson has assets, imports `sense_hat` (emulated), contains a
  construct recorded as running with a difference, or has language `python3` (the note says
  its fidelity in a browser runtime is unknown). Each reason is listed.
- **cannot run here**: the lesson imports a module neither engine provides (the measured list
  `SKULPT_MISSING_MODULES`, probed with `import <name>` under both engines: for example `json`,
  `os`, `numpy`, `socket`), uses a construct the chosen engine is recorded as rejecting, has a
  type other than `python`/`python3`, or imports `processing` when the Processing canvas
  cannot be provided. The module or construct is named, the files are shown as read-only text,
  and no Run control is offered.

Recorded facts in the current build: the stock engine rejects the integer turtle colour form,
`addshape` and `processing`; the fork engine rejects none of the fixtures' constructs under the
Runner's Python 3 language flag. The fork rejects a non-ASCII string literal (`SyntaxError:
invalid string (possibly contains a unicode character)`) only under the Python 2 language flag,
which the Runner does not use, so no construct is recorded as a non-ASCII rejection and the
rule is exercised in tests with injected facts.

The class is a prediction from a static scan of the source (best effort: it reads lines, not
the program). It does not show that a lesson prints what it printed on Trinket.

## What still fails or is not verified

- **No fixture is classified `cannot run here`.** The six Fidelity_Fixtures all run, so the
  agreement test checks the `runs` and `runs with notes` branches against browser results. The
  `cannot run here` branch is checked by property and unit tests, and by the raw engine probes
  for the missing-module list, not by a browser run of the Runner.
- **The agreement check covers six original lessons.** It says nothing about the rate at which
  real lessons run. The outside check (seven lessons, two finished) is the only measurement on
  real lessons and predates this work; it was not repeated with the fork, the emulator or the
  Processing canvas.
- **Stock engine, all seven lessons of the outside check**: not re-run, so the effect of the
  fork on those lessons is unmeasured.
- **Processing**: mouse handlers are defined but no mouse event was sent; only the 2D renderer
  was used; processing.sk and Processing.js are from 2018.
- **Sense HAT**: `show_message` and `show_letter` are shown as text, not on the LEDs; no
  joystick (`stick`), gyroscope, accelerometer or compass. Values are fixed, not realistic.
- **`python3` lessons**: still unknown. Trinket ran them on a server.
- **Asset availability**: always "availability unknown" until an index with asset records exists.
  The `image` module's use of archived copies was not exercised in the browser.
- **Python 2 flag**: the Runner uses the Python 3 flag for both engines. Lessons that use the
  Python 2 `print` statement fail on a syntax error; not measured here.
- **Fork engine**: Skulpt 0.11.1.34 is older than the stock engine; language features that the
  stock engine added since then may be missing under it. Only the fixtures and the regression
  checks above were run on it.
- **Stop for the fork**: the cooperative stop was measured (about 200 ms for a busy loop); the
  host's frame replacement remains the hard stop and was exercised only for the stock engine in
  `npm run verify:app`.
