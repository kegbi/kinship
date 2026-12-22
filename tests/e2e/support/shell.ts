import { expect, type Locator, type Page } from "@playwright/test";

/* Page object for the protected application shell's header. */

/** The button behind the member's portrait: theme, settings, signing out. */
export function memberMenuToggle(page: Page): Locator {
  return page.getByRole("button", { name: "Account and settings" });
}

/** Opens the member menu with a click unless it is already open. */
export async function openMemberPopover(page: Page): Promise<void> {
  const toggle = memberMenuToggle(page);
  if (await toggle.getAttribute("aria-expanded") !== "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

/**
 * Opens the Add menu and chooses what to add: "Log contact", "Person",
 * "Task", or "Reminder". The dialogs' items wait for the session.
 */
export async function openAdd(
  page: Page,
  item: "Log contact" | "Person" | "Reminder" | "Task",
): Promise<void> {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const menu = page.locator("#add-menu");
  await (item === "Person"
    ? menu.getByRole("link", { name: item })
    : menu.getByRole("button", { name: item })).click();
}

/**
 * Tabs from the top of the page through every header destination to the
 * member menu toggle, asserting the focus order on the way.
 */
export async function keyboardReachMemberMenuToggle(page: Page): Promise<void> {
  // The bell stays disabled, and out of the Tab order, until its handlers are
  // wired after the session loads (REL-039).
  await expect(page.getByRole("button", { name: /^Notifications/ }))
    .toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Kinship", exact: true }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Today", exact: true }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "People", exact: true }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Tasks", exact: true }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Journal", exact: true }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Search" }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Add", exact: true }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /^Notifications/ }))
    .toBeFocused();
  await page.keyboard.press("Tab");
  await expect(memberMenuToggle(page)).toBeFocused();
}

/** Reaches the member menu toggle by keyboard and opens it with Enter. */
export async function keyboardOpenMemberMenu(page: Page): Promise<void> {
  await keyboardReachMemberMenuToggle(page);
  await page.keyboard.press("Enter");
  await expect(memberMenuToggle(page)).toHaveAttribute("aria-expanded", "true");
}
