# MCP session: the Playwright MCP server looking at the built page

Configuration: `.kiro/settings/mcp.json` (`@playwright/mcp@0.0.86`, system Chrome, headless, isolated profile, only `http://127.0.0.1:4173` as an allowed origin).
The build was served locally with `serveDist({ port: 4173 })` from `tests/e2e/serve-dist.ts`.
Command: `kiro-cli chat --no-interactive --trust-workspace --trust-tools=@playwright "<prompt>"`, Kiro CLI 3.8.1, 2026-12-03, 24 s.
The prompt asked for the demonstration to be run and four values to be read from the frame. The screenshot is `mcp-demo-frame-390x844.png` (moved here from the working directory where the server wrote it). Agent output, colour codes removed:

```
[tool] Running: @playwright/browser_navigate
[tool] status: Completed
[tool] Running: @playwright/browser_click
[tool] status: Completed
[tool] Running: @playwright/browser_snapshot
[tool] status: Completed
[tool] Running: @playwright/browser_wait_for
[tool] status: Completed
[tool] Running: @playwright/browser_evaluate
[tool] Running: @playwright/browser_take_screenshot
[tool] status: Completed
[tool] status: Completed
All six stages showed "done" when I read the values. Stage 5, "Run the lesson", was still "working" right after the click, so I waited for the runner to finish first.

- `#demo-frame` `dataset.state`: `lit`
- `.tomb-dead` visibility: `hidden`
- Frame `getBoundingClientRect().top`: `-0.234375`
- `window.innerHeight`: `844`

The frame's top edge is a quarter of a pixel above the top of the viewport. It's essentially at the top edge, not fully below it.

The screenshot was saved as `mcp-demo-frame.png`.

I used only Playwright MCP tools: `browser_navigate`, `browser_click`, `browser_snapshot`, `browser_wait_for`, `browser_evaluate` and `browser_take_screenshot`.
```

What it showed: the frame is lit, the "No signal" text is hidden, and the frame top was 0.23 px above the top of the viewport (the page scrolls it to the top edge). The check in `tests/e2e/verify-app.ts` allows 2 px for that.
