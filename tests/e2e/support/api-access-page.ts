import { expect, type Page } from "@playwright/test";
import { answerQuestion } from "./questions.ts";

/** The API access page's "Create a token" form, filled in and sent. */
export interface TokenRequest {
  /** Exactly these permissions; without it, the token reads everything. */
  readonly allowed?: readonly string[];
  readonly name: string;
}

/**
 * Makes a personal API token on the open API access page and answers its
 * secret, which stays on the page until "I’ve saved it" is pressed.
 */
export async function createToken(
  page: Page,
  { allowed, name }: TokenRequest,
): Promise<string> {
  await page.getByRole("button", { name: "Create a token" }).click();
  const form = page.getByRole("dialog", { name: "Create a token" });
  await form.getByLabel("Name", { exact: true }).fill(name);
  if (allowed) {
    await form.getByRole("radio", { name: "Only what I choose" }).check();
    const boxes = form.getByRole("checkbox");
    await expect(boxes.first()).toBeVisible();
    // The list opens ticked as "Read everything" was.
    for (const box of await boxes.all()) await box.uncheck();
    for (const permission of allowed) {
      await form.getByRole("checkbox", { name: permission, exact: true })
        .check();
    }
  }
  await form.getByRole("button", { name: "Create token" }).click();
  const field = page.getByLabel("Token", { exact: true });
  await expect(field).toBeFocused();
  const secret = await field.inputValue();
  expect(secret).toMatch(/^kin_pat_[0-9a-f-]+\.[A-Za-z0-9_-]+$/);
  return secret;
}

/** Revokes the token called `name` on the open API access page. */
export async function revokeToken(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Revoke" }).click();
  await answerQuestion(page, "Revoke");
  await expect(page.getByRole("button", { name: `More for ${name}` }))
    .toHaveCount(0);
}
