import type { Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { addPersonDetail, openPerson, saveDialog } from "./support/profile.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

/** Signs in a new owner and opens the page of somebody nothing is known of. */
async function openSomebodyNew(
  page: Page,
  request: Parameters<typeof registerVerified>[0],
  email: string,
): Promise<string> {
  page.setDefaultTimeout(15_000);
  await registerVerified(request, {
    email,
    firstName: "Facts",
    lastName: "Writer",
    workspaceName: "Profile facts circle",
  });
  await signIn(page, email);
  const personId = await createPerson(page.request, {
    familyName: "Doe",
    givenName: "Jane",
  });
  await openPerson(page, personId);
  return personId;
}

test(
  "[PEOPLE-006] writes down what is known about a person, changes it, and takes it back",
  { annotation: { type: "flow", description: "PEOPLE-006" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    const personId = await openSomebodyNew(
      page,
      request,
      `profile-facts-${browserName}-${Date.now()}@example.test`,
    );
    const block = (name: string) => page.getByRole("region", { name });

    let dialog = await addPersonDetail(page, "Phone, email, or profile");
    await dialog.getByLabel("Phone, email, or link").fill("+44 20 7946 0000");
    // The number says what it is; the member says where it rings.
    await expect(
      dialog.getByRole("combobox", { name: "Kind" })
        .locator("option:checked"),
    ).toHaveText("Mobile");
    await dialog.getByText("Work", { exact: true }).click();
    await saveDialog(dialog);

    dialog = await addPersonDetail(page, "Address");
    await dialog.getByLabel("Street and number").fill("12 St James’s Square");
    await dialog.getByLabel("City").fill("London");
    await saveDialog(dialog);

    dialog = await addPersonDetail(page, "Work");
    await dialog.getByLabel("What they do").fill("Analyst");
    await dialog.getByLabel("Where").fill("Acme Studio");
    await saveDialog(dialog);

    dialog = await addPersonDetail(page, "How you met");
    await dialog.getByLabel("Where").fill("At a book fair");
    await saveDialog(dialog);

    dialog = await addPersonDetail(page, "Food they like or avoid");
    await dialog.getByLabel("What they like or can’t have")
      .fill("Allergic to peanuts\nDrinks tea, no coffee");
    await saveDialog(dialog);

    dialog = await addPersonDetail(page, "Pet");
    await dialog.getByLabel("Name").fill("Rex");
    await dialog.getByRole("combobox", { name: "Kind" })
      .selectOption({ label: "Dog" });
    await saveDialog(dialog);

    dialog = await addPersonDetail(page, "Tags");
    await dialog.getByRole("button", { name: "Tag" }).click();
    await page.getByRole("combobox", { name: "Tag" }).fill("Book club");
    await page.getByRole("option", { name: "Book club" }).click();
    await page.keyboard.press("Tab");
    await saveDialog(dialog);

    await openPerson(page, personId);
    await expect(block("Contact")).toContainText("+44 20 7946 0000");
    await expect(block("Contact")).toContainText("London");
    await expect(block("Work")).toContainText("Analyst");
    await expect(block("Work")).toContainText("Acme Studio");
    await expect(block("How you met")).toContainText("At a book fair");
    await expect(block("Good to know").getByRole("listitem")).toHaveText([
      "Allergic to peanuts",
      "Drinks tea, no coffee",
    ]);
    await expect(block("Pets")).toContainText("Rex");
    await expect(block("Tags").getByRole("link", { name: "Book club" }))
      .toHaveAttribute("href", /\/app\/people\?tag=/u);
    await expectAccessible(page);

    // A line is changed where it stands, and what is deleted is gone.
    await block("Contact").getByRole("button", { name: "+44 20 7946 0000" })
      .click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    dialog = page.getByRole("dialog", { name: "Edit contact" });
    await dialog.getByLabel("Phone, email, or link").fill("+44 20 7946 0001");
    await saveDialog(dialog);
    await block("Pets").getByRole("button", { name: "Rex" }).click();
    dialog = page.getByRole("dialog", { name: "Edit pet" });
    await dialog.getByRole("button", { name: "Delete pet" }).click();
    await answerQuestion(page, "Delete pet");
    await expect(block("Pets")).toHaveCount(0);
    await openPerson(page, personId, "pets");
    await expect(block("Contact")).toContainText("+44 20 7946 0001");
    await expect(block("Pets")).toContainText("Nothing yet.");
  },
);

test(
  "[PEOPLE-006] keeps what was typed on a phone until it is saved or dropped",
  { annotation: { type: "flow", description: "PEOPLE-006" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ height: 844, width: 390 });
    const personId = await openSomebodyNew(
      page,
      request,
      `profile-draft-${browserName}-${Date.now()}@example.test`,
    );
    const add = page.getByRole("button", { name: "Add a detail" });
    const food = page.getByLabel("What they like or can’t have");
    const discard = page.getByRole("alertdialog", { name: /^Discard/u });

    // An open dialog holds the keyboard, and Escape closes one left empty.
    let dialog = await addPersonDetail(page, "Food they like or avoid");
    await expectAccessible(page);
    for (let press = 0; press < 6; press++) await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(add).toBeFocused();

    // With words in it, Escape asks first; so does leaving the page.
    dialog = await addPersonDetail(page, "Food they like or avoid");
    await food.fill("No shellfish");
    await page.keyboard.press("Escape");
    await discard.getByRole("button", { name: "Cancel" }).click();
    page.once("dialog", (question) => void question.dismiss());
    await page.evaluate(() => globalThis.location.assign("/app/people"));
    await expect(food).toHaveValue("No shellfish");

    // A save that fails, and a turned phone, leave them as they are.
    const facts = (url: URL) =>
      url.pathname === `/api/v1/people/${personId}/facts/food-preferences`;
    await page.route(facts, (route) => route.fulfill({ status: 503 }));
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await page.setViewportSize({ height: 390, width: 844 });
    await expect(food).toHaveValue("No shellfish");
    await page.unroute(facts);
    await saveDialog(dialog);
    await expect(page.getByRole("region", { name: "Good to know" }))
      .toContainText("No shellfish");

    // Dropped is dropped: what was there before still is.
    await page.getByRole("button", { name: "No shellfish" }).click();
    await food.fill("Anything");
    await page.keyboard.press("Escape");
    await discard.getByRole("button", { name: "Discard" }).click();
    await openPerson(page, personId);
    await expect(page.getByRole("region", { name: "Good to know" }))
      .toContainText("No shellfish");
  },
);
