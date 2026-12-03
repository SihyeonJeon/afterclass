# Fidelity per lesson

Each lesson gets one class, computed by `core/src/fidelity.ts` and shown with its notes:
`runs here`, `runs with notes` or `cannot run here` (the cause is named and the files are shown read-only).

- **Type `python`**: Trinket ran it in the browser on Skulpt. The app runs it on Trinket's Skulpt fork
  (0.11.1.34) by default; stock Skulpt 1.2.0 is used where a measurement showed it is needed.
- **Type `python3`**: Trinket ran it on a server. Whether a browser runtime behaves the same is unknown, so it
  is at most `runs with notes`, and the note says so.
- **Type `html`**: Trinket ran it as a web page. The app shows it on `html-runner.html`, in a sandboxed frame that
  makes no network request unless each one is allowed (`docs/html-lessons.md`). `runs here` when the page needs
  nothing from outside; `runs with notes` when it needs images, names external hosts, refers to files the lesson
  lacks or has links that lead out; `cannot run here` when the lesson has no `.html` file or every one is empty.
  Measured on fixtures only.
- **Types `glowscript`, `blocks`, `pygame`, `music`, `java` and `R`**: the lesson is read from the capture and its
  files are shown as read-only text with the capture date, the Wayback link and the archived-copy statement, and
  offered as a zip. The class is `cannot run here`, the cause is the type, and there is no Run control. `blocks` and
  `music` store one plain text that isn't Python. The table of what each type does is `core/src/type-support.ts`.
- **Images**: assets Trinket hosted are gone. With the visitor's opt-in, the Runner requests the Internet
  Archive's copy where one exists, for every asset in the lesson's list, trying three captures in turn
  (rule and limits: `docs/runtime-fidelity.md`, "Which archived copy of an image is used"). Not every image was archived.
- **Sense HAT**: an emulator supplies the values; they don't come from a device.

What was measured: one recovered lesson printed the same output on Skulpt 1.2.0 as on CPython. That is one
lesson. The engine table (`docs/runtime-fidelity.md`, `docs/engine-table.json`) describes original fixtures
written for this project and nothing else. No rate for real lessons is known.

## Words for the state of a lesson

One vocabulary is used in the summary, the table, the report and the panel:

| Word | Meaning |
| --- | --- |
| not read yet / awaiting a capture / extraction failed | no lesson was read for this embed (the report says which, and the error kind) |
| read from a capture | a lesson object was extracted from a capture page. It says nothing about whether it runs |
| runs here, runs with notes, cannot run here | the predicted class of a lesson that was read |

The summary reads "R of T read from a capture (a runs here, b runs with notes, c cannot run here)". The word
"revived" isn't used: an earlier build counted a lesson as revived as soon as it was extracted, even when it could
not run.

## Which page was pasted

A pasted capture page is checked against the embed it was pasted for (`core/src/identity.ts`). In 7 of 7 real
captures the lesson object had `shortCode` equal to the 10-character embed ID and `id`, a 24-character hexadecimal
string. A 10- or 12-character embed ID is compared with `shortCode`; a 24-character one with `id`. That a 24-character
embed ID equals `id` is presumed and has not been verified.

- **Match**: the lesson is shown, and the provenance says which key matched.
- **Mismatch**: the page names another lesson. Nothing is run, no link is made for the selected embed, the message
  says which lesson the page is for, and "Treat it as its own entry" looks up that ID (index, then live check) and, if
  it is recoverable, opens the page under it. If it isn't, the page isn't used.
- **Could not be matched** (the key that applies is missing): the page is used only after "Use it anyway,
  unverified", and the panel and the report then say "identity not verified".
