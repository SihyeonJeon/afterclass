# Lessons of type `html`

Lessons of type `html` run on a second static page, `html-runner.html`, not on `runner.html`. Everything
here was measured in one browser, Chromium 159.0.8154.6 (the one Playwright installs), on fixtures written for
this project. Other browsers are untested. No figure exists for how many of the 1,103 `html` captures in the
index show their lesson here.

## What an `html` capture holds

An outside look at 10 random `html` captures (not kept in this repository) found, in all 10, a lesson object whose
`code` is the entity-escaped JSON array of files:

| Shape | Captures of the 10 |
| --- | --- |
| `index.html` | 10 |
| `style.css` | 5 |
| a `.js` file (one of them a 12 kB library) | 2 |
| an empty extra file | 1 |
| 3 to 11 image assets (same asset address shape as in `python` lessons) | 4 |
| a reference to external hosts (a video embed and a blog image host) | 1 |
| an original address with a query string | 7 |

This is a look at 10, not a rate. The fixtures (`tests/fixtures/types.ts`) cover each shape.

## How a page is put together

`core/src/html-lesson.ts` (pure: no DOM, no network) takes the lesson's files and one page name and returns one
page of text. The page is read by a small tokenizer, not a DOM, so the lesson panel's class and the page that is
shown come from the same scan.

- `<link rel="stylesheet" href="style.css">` becomes a `<style>` element; `<script src="calc.js">` becomes an
  inline script (a `defer` script keeps its order and moves to the end of the body); `url(...)` and `@import` in
  style sheets, `<style>` elements and `style` attributes, and `src`, `srcset`, `poster`, `data` and `background`
  attributes, are resolved to a lesson file, to an asset, or to the empty image.
- A name is compared after removing the query string and fragment, decoding percent escapes and removing `./`
  and a leading `/`. When there is no exact match it is compared ignoring case, then by its last path part.
- A lesson file named by an image attribute becomes a `data:` address if it is text (`svg`, `css`, `js`,
  `html`, `txt`, `json`), otherwise the empty image.
- An asset becomes the empty image unless the visitor turned archived images on and the image loaded.
- A link to another `.html` file of the lesson shows that page (the page chooser follows). Any other link is made
  inert and the page says it wasn't followed. `<base>` and `<meta http-equiv="refresh">` are removed.
- An address with a host stays as written and is listed. An address inside a script's text (`https://host/...`) is
  listed as "text in a script": the page may or may not request it.
- A page that cannot be read as HTML still comes out: whatever isn't a tag is copied as text.

## The security position

The archived page's scripts are somebody else's code. They run only inside a sandbox, and by default they can
request nothing.

1. **Three frames, each sandboxed with `allow-scripts` only.** `index.html` holds `html-runner.html` (the editor,
   the controls, the lists). `html-runner.html` holds `lesson-frame.html`, where the lesson's page runs. None has
   `allow-same-origin`, `allow-popups`, `allow-top-navigation`, `allow-forms` or `allow-modals`, so each has an
   opaque origin: no cookies, no storage shared with the site, no access to the page that holds it, no new
   windows, no forms.
2. **A policy of its own for the lesson, from a real page.** The lesson frame has to be a real page of this site.
   Measured: a `srcdoc`, a `data:` and a `blob:` frame each inherit the policy of the page that holds them (an
   inline script was blocked in all three under `script-src 'self'`), so none of them can have a policy of its own.
   `lesson-frame.html` has a fixed policy that is only a ceiling (it names no host). Its script waits for one
   message from `html-runner.html` with the page and the policy, adds the policy as a second `<meta>` element
   before any lesson text exists, and asks the browser to load `https://csp-probe.invalid/probe.gif`. Only if the
   browser reports a `securitypolicyviolation` for that address does it write the page. Otherwise it writes
   nothing and says it refused (browser check: "refusal").
3. **The policy.** With nothing allowed: `default-src 'none'`; inline scripts and styles; `img-src`, `font-src` and
   `media-src` with `data:` only; `connect-src 'none'`; `frame-src 'none'`; `object-src 'none'`; `base-uri 'none'`;
   `form-action 'none'`. `'unsafe-eval'` is in `script-src` only, because a lesson may use it. Each origin the
   visitor allows is added to the directives that make a request, and nowhere else. `web.archive.org` is added to
   `img-src` only while archived images are on and at least one loaded.
4. **Opt-ins, off at the start.** The lesson view lists the external hosts the page refers to (one control each,
   each allowing that host and no other) and the Trinket-hosted images it needs (archived image mode, with the same
   attempt rule and limits as for Python lessons, `docs/runtime-fidelity.md`). Neither is stored in a replacement
   link: a link always opens with both off.
5. **Removing the policy element doesn't lift it.** The network fixture removes every `<meta>` element before it
   tries each request; none left the origin.
6. **Navigation of the frame itself.** The lesson page's policy has no directive for a script that sets its own
   frame's address. Measured with a page that holds the frame and has no `frame-src`: `location.href`,
   `location.replace`, a click on a link the script made, a `<meta http-equiv="refresh">` the script inserted, a
   delayed assignment and `navigation.navigate()` each made the browser request the address, and the Navigation
   API's `navigate` event did not stop them. A form submission and `window.open` made no request. The policy of the
   page that holds the frame does stop them: a frame's navigations are checked against its embedder's `frame-src`,
   and `html-runner.html` sets `frame-src 'self'`. The browser check runs the delayed `location.href` case both
   ways (control: the request is made; the HTML runner: it isn't). The other cases were run outside the
   repository, once, and aren't repeated by any check.
7. **What nothing here stops.** A lesson script can use the visitor's processor and memory, and a loop that never
   ends can freeze the frame. Whether that freezes the page around it wasn't measured. Refresh replaces the frame.
   A page can show anything its author wrote, including text that imitates this site, so the frame is labelled and
   the provenance is shown beside it. A request the visitor allowed goes to that host with no cookies (opaque
   origin), and the host sees the visitor's address. Whether the referrer policy of `lesson-frame.html` still
   holds after the page is written wasn't checked.
8. **Not measured.** Firefox and Safari. If a browser doesn't report the probe violation, the frame refuses and
   shows nothing.

## Class and notes

`runs here`: the page needs nothing from outside. `runs with notes`: it needs images (named), refers to external
hosts (named), refers to files the lesson lacks (named), has links that lead out (counted), or had something
removed (a meta refresh). `cannot run here`: the lesson has no `.html` file, or every `.html` file is empty, and
the cause is named. The scan doesn't find images that a script builds an address for, and they aren't shown.

## What the browser checks show

`npm run verify:types` (`tests/e2e/verify-types.ts`) logs, for each fixture opened with every opt-in off, every
request that the browser sends outside the origin that serves the app, and runs a second server that records what
reaches it. For the 10 shapes: 0 requests outside the app's origin and 0 hits on the second server. With the
second server allowed for the network fixture, its attempts do reach it, so the zero above is a result of the
policy and not of a fixture that tries nothing. Allowing one host reaches that host and not the other host named in
the same page. Archived images on, with the archive intercepted: only the archive's image addresses are requested,
and none before the control is used. The same check opens each of the six types that are read and offered as files.
