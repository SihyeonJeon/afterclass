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
| Proxy (optional, not deployed) | `app/src/adapters/proxy.ts` | Would fetch the capture through the fetch proxy in `proxy/`. Active only in a build with `VITE_PROXY_URL` set; the published site is built without it. A failure switches the panel to the manual steps. |
| Bundled | `app/src/adapters/demo.ts` | Reads `demo/capture.html`, shipped with the page, for the demonstration only. No archive request. |

The text goes to `extractLesson` (`core/src/extract.ts`), which finds `trinketObject`, un-escapes it,
parses it as JSON and validates the shape. It never evaluates the page.

Capture addresses are built and checked by `core/src/wayback-url.ts`:
`https://web.archive.org/web/<14-digit timestamp>id_/https://trinket.io/embed/<type>/<id>[?query]`. The
proxy refuses every other shape with the same code.
