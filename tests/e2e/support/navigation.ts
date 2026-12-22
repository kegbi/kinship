import type { Page } from "@playwright/test";

/**
 * Waits for the `load` event of the page's current document. `toHaveURL`
 * passes as soon as an app-driven navigation commits, while that document is
 * still loading; a spec's own `goto` or `reload` issued then interrupts the
 * load, which Linux WebKit reports as "WebKit encountered an internal error"
 * (REL-042). Call this after an app-driven navigation and before the spec
 * navigates on its own.
 */
export async function settleNavigation(page: Page): Promise<void> {
  await page.waitForLoadState("load");
}

/**
 * Waits until the person page has nothing left in flight: the person, their
 * history, and the note that they were looked at, which the page marks with
 * `data-settled`. A spec that navigates away before that cancels a request,
 * after which Linux WebKit left the next page's API requests unanswered
 * (REL-046). Call this before leaving a person's page.
 */
export async function settlePersonWorkspace(page: Page): Promise<void> {
  await settleNavigation(page);
  await page.locator("[data-person-ready][data-settled]").waitFor();
}
