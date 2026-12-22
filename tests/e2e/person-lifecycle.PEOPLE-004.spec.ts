import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { origin } from "./support/env.ts";
import { settlePersonWorkspace } from "./support/navigation.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  choosePersonAction,
  openPerson,
  saveDialog,
} from "./support/profile.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[PEOPLE-004] says who somebody is, and when they died as far as it is known",
  {
    annotation: [
      { type: "flow", description: "PEOPLE-004" },
      { type: "flow", description: "PEOPLE-005" },
      { type: "leaf", description: "GAP-047" },
    ],
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(15_000);
    const email = `identity-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Identity",
      lastName: "Keeper",
      workspaceName: "Identity circle",
    });
    await signIn(page, email);
    const personId = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await openPerson(page, personId);
    const edit = page.getByRole("dialog", { name: "Edit Ada" });
    await choosePersonAction(page, "Edit name and details");
    await edit.getByLabel("Nickname").fill("Enchantress");
    await edit.getByLabel("In a sentence").fill("Wrote the first program");
    await edit.getByLabel("Gender").selectOption({ label: "Woman" });
    // Somebody else changed her meanwhile: nothing typed is lost, and it is
    // saved over theirs only when asked again.
    databaseSql(
      `update crm.people set updated_at = updated_at + interval '1 second'
        where id = ${sqlLiteral(personId)}::uuid`,
    );
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit.getByRole("alert")).toContainText("changed somewhere");
    await expect(edit.getByLabel("Nickname")).toHaveValue("Enchantress");
    await saveDialog(edit);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText("Ada Lovelace “Enchantress”");

    // Having died asks for the day at once; the year may stay unknown.
    await choosePersonAction(page, "Edit name and details");
    await edit.getByLabel("They have died").check();
    await edit.getByRole("button", { name: "Save" }).click();
    const day = page.getByRole("dialog", { name: "The day they died" });
    await day.getByLabel("Day", { exact: true }).fill("27");
    await day.getByLabel("Month").selectOption({ label: "November" });
    await saveDialog(day);
    const died = page.getByText("Died November 27");
    await expect(died).toBeVisible();
    await expectAccessible(page);
    await settlePersonWorkspace(page);
    await page.reload();
    await expect(died).toBeVisible();
    await expect(page.getByText("Wrote the first program")).toBeVisible();

    // Taking it back keeps the day that was written down.
    await settlePersonWorkspace(page);
    await choosePersonAction(page, "Edit name and details");
    await expect(edit.getByLabel("Gender").locator("option:checked"))
      .toHaveText("Woman");
    await edit.getByLabel("They have died").uncheck();
    await saveDialog(edit);
    await expect(died).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Dates" }))
      .toContainText("November 27");
  },
);

test(
  "[PEOPLE-004] archives a person, brings them back, and deletes them",
  { annotation: { type: "flow", description: "PEOPLE-004" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(15_000);
    const email = `lifecycle-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Lifecycle",
      lastName: "Writer",
      workspaceName: "Lifecycle circle",
    });
    await signIn(page, email);
    const personId = await createPerson(page.request, {
      familyName: "Byron",
      givenName: "Ada",
    });
    const url = `/app/people/${personId}`;
    const inList = page.getByRole("link", { name: "Ada Byron" });

    // Archived, nothing about them can change, here or past the page.
    await openPerson(page, personId);
    await choosePersonAction(page, "Archive");
    const notice = page.getByRole("note");
    await expect(notice).toContainText("Ada is archived");
    await expect(page.getByRole("button", { name: "Log contact" }))
      .toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add a detail" }))
      .toHaveCount(0);
    const refused = await page.request.put(
      `${origin}/api/v1${url.slice("/app".length)}/star`,
      { headers: { origin } },
    );
    expect(refused.status()).toBe(409);
    await expectAccessible(page);

    // They moved from one list to the other, and back again.
    await page.goto("/app/people");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(inList).toHaveCount(0);
    await page.goto("/app/people/archived");
    await inList.click();
    await expect(page).toHaveURL(new RegExp(`${url}$`, "u"));
    await notice.getByRole("button", { name: "Restore" }).click();
    await expect(page.getByRole("button", { name: "Log contact" }))
      .toBeVisible();
    await settlePersonWorkspace(page);
    await page.goto("/app/people");
    await inList.click();
    await settlePersonWorkspace(page);

    // Deleting waits for the exact words, and Escape leaves everything.
    const deletions: string[] = [];
    page.on("request", (sent) => {
      if (sent.method() === "DELETE") deletions.push(sent.url());
    });
    const dialog = page.getByRole("dialog", { name: "Delete Ada Byron?" });
    await choosePersonAction(page, "Delete…");
    await expect(dialog.getByRole("textbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "More" })).toBeFocused();
    await choosePersonAction(page, "Delete…");
    await dialog.getByRole("textbox").fill("DELETE Ada Byron");
    await dialog.getByRole("button", { name: "Delete" }).dblclick();
    await expect(page).toHaveURL(/\/app\/people$/u);
    expect(deletions).toHaveLength(1);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(inList).toHaveCount(0);
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1, name: "Nobody here" }))
      .toBeVisible();
    expect(databaseValue(
      `select count(*) from crm.people where id = ${
        sqlLiteral(personId)
      }::uuid and deleted_at is not null`,
    )).toBe("1");
  },
);
