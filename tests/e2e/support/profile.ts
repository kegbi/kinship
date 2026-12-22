import { expect, type Locator, type Page } from "@playwright/test";
import { settlePersonWorkspace } from "./navigation.ts";

/* Page object for the page of one person, `/app/people/:personId`. */

/** Opens a person's page, at `section` if given, and waits for all of it. */
export async function openPerson(
  page: Page,
  personId: string,
  section?: string,
): Promise<void> {
  await page.goto(
    `/app/people/${personId}${section ? `?section=${section}` : ""}`,
  );
  await settlePersonWorkspace(page);
}

/** Opens "More", the person's menu, unless it is open already. */
export async function openPersonMenu(page: Page): Promise<Locator> {
  const menu = page.getByRole("menu", { name: "More", exact: true });
  if (!await menu.isVisible()) await page.locator("#person-more").click();
  await expect(menu).toBeVisible();
  return menu;
}

/** Opens "More" and chooses `item` in it. */
export async function choosePersonAction(
  page: Page,
  item: string | RegExp,
): Promise<void> {
  const menu = await openPersonMenu(page);
  await menu.getByRole("menuitem", { name: item }).click();
}

/** Opens "Add a detail", chooses `item`, and answers the dialog it opens. */
export async function addPersonDetail(
  page: Page,
  item: string | RegExp,
): Promise<Locator> {
  // Held as long as people do: the menu is open before the button is let go.
  await page.getByRole("button", { name: "Add a detail" })
    .click({ delay: 120 });
  await page.getByRole("menuitem", { name: item }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the menu of one row, "More for …", and chooses `item` in it. */
export async function chooseFor(
  page: Page,
  row: string,
  item: string | RegExp,
): Promise<void> {
  await page.getByRole("button", { exact: true, name: `More for ${row}` })
    .click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** Saves an open dialog; it closes once the page shows what was saved. */
export async function saveDialog(dialog: Locator): Promise<void> {
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
}
