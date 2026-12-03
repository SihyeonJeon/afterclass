import type { Page } from "@playwright/test";

/** Opens the paste box behind "Paste your own embeds" (Req 59.1) when it is closed. */
export async function openPaste(page: Page): Promise<void> {
  if (await page.locator("#paste-input").isVisible()) return;
  await page.locator("#own-embeds-toggle").click();
  await page.locator("#paste-input").waitFor({ state: "visible" });
}
