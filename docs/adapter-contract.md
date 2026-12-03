# Capture adapter contract

A capture is the raw text of one archived Trinket embed page. The app obtains it through a
`CaptureAdapter` (`core/src/adapter.ts`):

```ts
interface CaptureAdapter {
  readonly kind: "manual" | "proxy" | "bundled";
  fetchCapture(entry: IndexEntry): Promise<CaptureResult>;
}
type CaptureResult = { ok: true; text: string } | { ok: false; error: CaptureFetchError };
```

`CaptureFetchError.kind` is one of `network-error`, `timeout`, `not-found`, `proxy-rejected`; `message` is
plain text. An adapter never throws for an expected failure and never executes or renders what it returns.

| Adapter | File | What it does |
| --- | --- | --- |
| Manual (default) | `app/src/adapters/manual.ts` | The visitor opens the capture link, copies the page source and pastes or drops it (5 MB limit). Works on static hosting with nothing else. |
<!-- proxy:adapter -->
| Proxy (optional, not deployed) | `app/src/adapters/proxy.ts` | Would fetch the capture through the fetch proxy in `proxy/`. Active only in a build with `VITE_PROXY_URL` (or `PROXY_URL` in `core/src/product.ts`) set; this build has none. A failure switches that lesson to the Manual adapter and says so. |
<!-- /proxy:adapter -->
| Bundled | `app/src/adapters/demo.ts` | Reads `demo/capture.html`, shipped with the page, for the demonstration only. No archive request. |

The text goes to `extractLesson` (`core/src/extract.ts`), which finds `trinketObject`, un-escapes it,
parses it as JSON and validates the shape. It never evaluates the page.

Capture addresses are built and checked by `core/src/wayback-url.ts`:
`https://web.archive.org/web/<14-digit timestamp>id_/https://trinket.io/embed/<type>/<id>[?query]`. The
proxy refuses every other shape with the same code.

## The manual step: what was tried to shorten it

The visitor has to bring the capture's text to this page. Each way of reading it from the page was tried
in headless Chromium (3 December 2026) against a real capture on web.archive.org. The capture text is not
kept in this repository.

| Route | Result | Why |
| --- | --- | --- |
| `fetch(captureUrl)` from this page | Fails with "Failed to fetch". | The archive's raw captures send no `Access-Control-Allow-Origin` header, so the browser refuses to hand the response to a page on another origin (CORS). |
| `fetch(captureUrl, { mode: "no-cors" })` | Resolves, but the response is opaque: type `opaque`, status 0, body length 0. | A no-cors response exists so a page can cache or display it. A script can't read it. |
| An `<iframe src=captureUrl>` and reading its document | The frame loads. Reading `contentDocument` throws. | Same-origin policy. The frame is on web.archive.org and this page isn't. |
| A `<script src=captureUrl>` | Can't hold the page into this page. | The capture is HTML, so it is a syntax error as a script, and a cross-origin script exposes no text. |
| Rendered text (select all on the capture tab) | 118 characters, no lesson. | The lesson sits in an inline script, which isn't part of the visible text. Pasted rendered text works only when it still holds the object, which a plain copy of the view leaves out. |
| Dropping the capture link onto this page | Gives the address and nothing else. | The drop holds the URL as text. Reading it takes one of the first three routes. The page says so and shows the steps again. |
| A bookmark clicked on the capture page | Works on the page whose address ends in `id_`. | The script runs on web.archive.org, so `fetch(location.href)` there is same-origin. It compresses the text and opens this page with the text in the address fragment. |

### The bookmark (used, optional, desktop)

`core/src/handoff.ts` builds a `javascript:` address. The visitor drags it to the bookmarks bar once, then
clicks it on the open capture page. It needs no server and no extension. Measured:

- On the real `id_` capture the bookmark read the page and opened the app address with a fragment that
  decoded to the same lesson as the direct copy. The archive's content security policy allows inline
  script (`default-src` includes `'unsafe-inline'`), so a click on a `javascript:` link ran it.
- On the archive's toolbar version (no `id_`) nothing happened and no message appeared. The toolbar's own
  script replaces `location`, `fetch` and the page's globals. The panel says so.
- On the archive's "not archived" page it showed its own message and opened nothing.
- Popups: `window.open` succeeded after a real click. The code falls back to navigating the capture tab
  when a browser blocks the popup.
- Chrome's address-bar rules differ per browser. Firefox, Safari and Edge were untested.
- It needs `CompressionStream("deflate-raw")`. Without it the bookmark says so and the paste route remains.

The app reads `#capture=` on load, clears the address, treats the text as untrusted (at most 1.5 million
characters of fragment and 5 MB inflated), and runs it through the same extraction and identity checks as
a pasted page. The page's own ID is looked up in the index, so the entry has a capture address to cite.
Keyboard users have a button that copies the bookmark address.

### What each browser's "save" gives

| Save | What it holds | Read? |
| --- | --- | --- |
| Raw page source (view source, select all, copy) | The original text, including the inline script. | Yes. Measured. |
| A DOM serialization of the loaded capture (what "Webpage, complete" and Firefox's "complete" write) | `outerHTML` held the script text and the lesson. | Yes. Measured with `outerHTML`, since the Save As dialog can't be driven by a script. The dialog itself wasn't exercised. |
| Chrome or Edge "Webpage, single file" (`.mhtml`) | A multipart message, quoted-printable. 9 text parts in the sample. | No. Measured with the same MHTML generator (`Page.captureSnapshot`): the inline script is left out, so the lesson isn't in the file. The app says so. The reader still decodes MHTML (quoted-printable, base64) from tools that keep scripts, and is tested on fixtures. |
| Safari "Web Archive" (`.webarchive`) | A property list, binary or XML, with the page bytes in `WebResourceData`. | Read by the code, tested on property lists written to Apple's format (the binary one parses with Python's `plistlib`). Untested with a file from Safari. |
| Chrome for Android "Download page" | Expected to be MHTML from the same generator. | Presumed unreadable. Untested on a phone. |
| iOS Safari Share, Options, Web Archive | Expected to be a `.webarchive`. | Untested on a phone. |
| "Text only" saves (Firefox) | The visible text. | Unreadable for the same reason as rendered text. |

Not feasible without a server or an extension: reading a capture from this page by any request; reading a
`.mhtml` from Chrome or Edge; a bookmark on iOS (no drag to a bookmarks bar, and a phone was not tried).
