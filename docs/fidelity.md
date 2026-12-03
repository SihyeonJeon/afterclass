# Fidelity per lesson

Each lesson gets one class, computed by `core/src/fidelity.ts` and shown with its notes:
`runs`, `runs with notes` or `cannot run here` (the cause is named and the files are shown read-only).

- **Type `python`**: Trinket ran it in the browser on Skulpt. The app runs it on Trinket's Skulpt fork
  (0.11.1.34) by default; stock Skulpt 1.2.0 is used where a measurement showed it is needed.
- **Type `python3`**: Trinket ran it on a server. Whether a browser runtime behaves the same is unknown, so it
  is at most `runs with notes`, and the note says so.
- **Other types** (`html`, `glowscript`, `blocks`, `pygame`, `music`, `java`, `R`): recognized and reported as
  not run here.
- **Images**: assets Trinket hosted are gone. With the visitor's opt-in, the Runner requests the Internet
  Archive's copy where one exists. Not every image was archived.
- **Sense HAT**: an emulator supplies the values; they do not come from a device.

What was measured: one recovered lesson printed the same output on Skulpt 1.2.0 as on CPython. That is one
lesson. The engine table (`docs/runtime-fidelity.md`, `docs/engine-table.json`) describes original fixtures
written for this project and nothing else. No rate for real lessons is known.
