import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { origin } from "./env.ts";

/* Page object for the export page, `/app/settings/export`. */

export interface ExportedFile {
  readonly bytes: Buffer;
  readonly name: string;
  /** The address it came from, which works once. */
  readonly url: string;
}

/**
 * The file `press` makes the page save, as the page would get it. WebKit tells
 * nobody of a download over the test gateway's certificate (REL-104), and an
 * address works once, so there the file is fetched before the page has it.
 */
async function fetchedFile(
  page: Page,
  press: () => Promise<void>,
): Promise<ExportedFile> {
  let file: ExportedFile | undefined;
  await page.route("**/api/v1/exports/*/downloads", async (route) => {
    const answer = await route.fetch();
    const { href } = await answer.json() as { readonly href: string };
    const url = new URL(href, origin).href;
    const saved = await page.request.get(url);
    const named = saved.headers()["content-disposition"] ?? "";
    file = {
      bytes: await saved.body(),
      name: /filename="?([^";]+)/.exec(named)?.[1] ?? "",
      url,
    };
    await route.fulfill({ response: answer });
  }, { times: 1 });
  await press();
  await expect.poll(() => file).toBeDefined();
  return file!;
}

/** The file the browser saves once `press` is done. */
export async function savedFile(
  page: Page,
  press: () => Promise<void>,
): Promise<ExportedFile> {
  if (page.context().browser()?.browserType().name() === "webkit") {
    return await fetchedFile(page, press);
  }
  const started = page.waitForEvent("download");
  await press();
  const download = await started;
  return {
    bytes: await readFile(await download.path()),
    name: download.suggestedFilename(),
    url: download.url(),
  };
}

/** Exports the workspace as `format` and answers the file that was saved. */
export async function exportAs(
  page: Page,
  format: "Address book (vCard)" | "Monica (JSON)" | "Spreadsheet (CSV)",
): Promise<ExportedFile> {
  await page.getByRole("radio", { name: format }).check();
  return await savedFile(
    page,
    () => page.getByRole("button", { exact: true, name: "Export" }).click(),
  );
}
