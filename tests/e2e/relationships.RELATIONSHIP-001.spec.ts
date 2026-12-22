import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  addPersonDetail,
  choosePersonAction,
  openPerson,
  saveDialog,
} from "./support/profile.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[RELATIONSHIP-001] says who two people are to each other, on both their pages",
  { annotation: { type: "flow", description: "RELATIONSHIP-001" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(15_000);
    const email = `relationships-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Family",
      lastName: "Keeper",
      workspaceName: "Relationship circle",
    });
    await signIn(page, email);
    const jane = await createPerson(page.request, {
      familyName: "Doe",
      givenName: "Jane",
    });
    const john = await createPerson(page.request, {
      familyName: "Doe",
      givenName: "John",
    });
    const family = page.getByRole("region", { name: "Family and friends" });
    const row = (name: string) =>
      family.getByRole("listitem").filter({ hasText: name });
    const who = page.getByRole("combobox", { name: "Choose or add someone" });

    // Somebody who is here is found by name, with the keyboard alone.
    await openPerson(page, jane);
    let dialog = await addPersonDetail(page, "Family or friend");
    await dialog.getByRole("button", { name: "Choose or add someone" })
      .press("Enter");
    await who.fill("joh");
    await expect(page.getByRole("option", { name: "John Doe" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Remove John Doe" }))
      .toBeFocused();
    await dialog.getByLabel("Who they are to Jane")
      .selectOption({ label: "Parent" });
    await saveDialog(dialog);
    await expect(row("John Doe")).toContainText("parent");

    // His page says it from his side, and may change the word for both.
    await row("John Doe").getByRole("link", { name: "John Doe" }).click();
    await expect(page).toHaveURL(new RegExp(`${john}$`, "u"));
    await expect(row("Jane Doe")).toContainText("child");
    await row("Jane Doe").getByRole("button", { name: /^child/u }).click();
    dialog = page.getByRole("dialog", { name: "Jane Doe" });
    await dialog.getByLabel("Who they are to John")
      .selectOption({ label: "Grandchild" });
    await saveDialog(dialog);
    await openPerson(page, jane);
    await expect(row("John Doe")).toContainText("grandparent");
    await expectAccessible(page);

    // Somebody new is added by the name that was typed, and has a page.
    dialog = await addPersonDetail(page, "Family or friend");
    await dialog.getByRole("button", { name: "Choose or add someone" }).click();
    await who.fill("Mary Major");
    await page.getByRole("option", { name: "Mary Major" }).click();
    await dialog.getByLabel("Who they are to Jane")
      .selectOption({ label: "Friend" });
    await saveDialog(dialog);
    await expect(row("Mary Major").getByRole("link", { name: "Mary Major" }))
      .toHaveAttribute("href", /^\/app\/people\/[0-9a-f-]+$/u);

    // With one of them archived nothing between the two can change.
    await openPerson(page, john);
    await choosePersonAction(page, "Archive");
    await expect(page.getByRole("note")).toBeVisible();
    await expect(row("Jane Doe").getByRole("button")).toHaveCount(0);
    await openPerson(page, jane);
    await row("John Doe").getByRole("button").click();
    dialog = page.getByRole("dialog", { name: "John Doe" });
    await dialog.getByLabel("Who they are to Jane")
      .selectOption({ label: "Friend" });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Restore");
    await openPerson(page, john);
    await page.getByRole("button", { name: "Restore" }).click();
    await expect(row("Jane Doe").getByRole("button")).toBeVisible();

    // Removing the link leaves both of them here.
    await openPerson(page, jane);
    await row("John Doe").getByRole("button").click();
    await dialog.getByRole("button", { name: "Remove" }).click();
    await answerQuestion(page, "Remove");
    await expect(row("John Doe")).toHaveCount(0);
    await openPerson(page, john);
    await expect(page.getByRole("heading", { level: 1, name: "John Doe" }))
      .toBeVisible();
    await expect(family).toHaveCount(0);
  },
);
