import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { databaseValue, sqlLiteral } from "./support/database.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { addPersonDetail, openPerson, saveDialog } from "./support/profile.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[PEOPLE-005] writes down as much of a date as is known, and is reminded of it",
  { annotation: { type: "flow", description: "PEOPLE-005" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(15_000);
    const email = `important-dates-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Dates",
      lastName: "Writer",
      workspaceName: "Important dates circle",
    });
    await signIn(page, email);
    const personId = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await openPerson(page, personId);
    const dates = page.getByRole("region", { name: "Dates" });
    const ahead = page.getByRole("region", { name: "Coming up" });
    /** How many reminders the dates hold by now. */
    const reminders = () =>
      databaseValue(
        `select count(*) from crm.reminders where person_id = ${
          sqlLiteral(personId)
        }::uuid and is_active`,
      );

    // A day that does not exist is refused; a year alone, and a guess at that,
    // is enough, and nobody can be reminded of it.
    let dialog = await addPersonDetail(page, "Birthday or another date");
    await dialog.getByLabel("Day", { exact: true }).fill("31");
    await dialog.getByLabel("Month").selectOption({ label: "April" });
    await dialog.getByLabel("Year", { exact: true }).fill("1984");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toContainText("no such day");
    await dialog.getByLabel("Day", { exact: true }).fill("");
    await dialog.getByLabel("Month").selectOption("");
    await dialog.getByLabel("The year is a guess").check();
    await saveDialog(dialog);
    await expect(dates.getByRole("listitem")).toContainText("about 1984");
    expect(reminders()).toBe("0");

    // The rest is learned later, and comes round every year from then on.
    await dates.getByRole("button", { name: "about 1984" }).click();
    dialog = page.getByRole("dialog", { name: "Edit date" });
    await dialog.getByLabel("Day", { exact: true }).fill("29");
    await dialog.getByLabel("Month").selectOption({ label: "February" });
    await saveDialog(dialog);
    await expect(dates).toContainText("February 29, about 1984");
    expect(reminders()).toBe("1");

    // A day of their own, without a year, and only the month you met.
    const soon = new Date(Date.now() + 10 * 86_400_000);
    dialog = await addPersonDetail(page, "Birthday or another date");
    await dialog.getByRole("button", { name: "Another date" }).click();
    await dialog.getByLabel("What day is it?").fill("Citizenship day");
    await dialog.getByLabel("Day", { exact: true })
      .fill(String(soon.getUTCDate()));
    await dialog.getByLabel("Month")
      .selectOption(String(soon.getUTCMonth() + 1));
    await saveDialog(dialog);
    await expect(ahead).toContainText("Citizenship day");
    expect(reminders()).toBe("2");
    dialog = await addPersonDetail(page, "Birthday or another date");
    await dialog.getByRole("button", { name: "The day you met" }).click();
    await dialog.getByLabel("Month").selectOption({ label: "April" });
    await dialog.getByLabel("Year", { exact: true }).fill("2012");
    await saveDialog(dialog);

    await openPerson(page, personId, "important-dates");
    await expect(dates.getByRole("heading", { name: "Dates" })).toBeFocused();
    await expect(dates.getByRole("listitem")).toHaveCount(3);
    for (const words of ["February 29, about 1984", "April 2012"]) {
      await expect(dates).toContainText(words);
    }
    await expectAccessible(page);

    // What is deleted reminds nobody any more.
    await dates.getByRole("listitem").filter({ hasText: "Citizenship day" })
      .getByRole("button").click();
    await dialog.getByRole("button", { name: "Delete date" }).click();
    await answerQuestion(page, "Delete date");
    await expect(dates.getByRole("listitem")).toHaveCount(2);
    await expect(ahead).not.toContainText("Citizenship day");
    expect(reminders()).toBe("1");
  },
);
