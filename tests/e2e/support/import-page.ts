import { expect, type Page } from "@playwright/test";
import { waitForIsland } from "./islands.ts";

/* Page object for a new import, `/app/settings/import/new`. */

/** Opens the page and chooses `file` on it; the next step says what is in it. */
export async function chooseImport(
  page: Page,
  file: {
    readonly buffer: Buffer;
    readonly mimeType: string;
    readonly name: string;
  },
): Promise<void> {
  await page.goto("/app/settings/import/new");
  await expect(page.locator("body")).toHaveAttribute(
    "data-page-id",
    "settings.import-new",
  );
  await waitForIsland(page, "settings-import-new");
  await page.getByLabel("Choose a file").setInputFiles(file);
}

/** The title of the step the page is at. */
export async function expectImportStep(
  page: Page,
  title: string,
): Promise<void> {
  await expect(page.getByRole("heading", { exact: true, name: title }))
    .toBeVisible();
}
