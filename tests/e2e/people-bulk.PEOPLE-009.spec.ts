import { readFile } from "node:fs/promises";
import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { origin } from "./support/env.ts";
import { waitForIsland } from "./support/islands.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { submitSignIn } from "./support/sign-in.ts";

test(
  "[PEOPLE-009] tags, archives, restores, saves, and deletes several people at once",
  { annotation: { type: "flow", description: "PEOPLE-009" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const email = `bulk-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Bulk",
      lastName: "Keeper",
      workspaceName: "Bulk circle",
    }, bareToken);
    await submitSignIn(page, email);
    const person = (givenName: string, familyName: string) =>
      createPerson(page.request, { familyName, givenName });
    const ada = await person("Ada", "Lovelace");
    await person("Alan", "Turing");
    await person("Grace", "Hopper");
    const mary = await person("Mary", "Somerville");
    databaseSql(`
      insert into crm.tags (workspace_id, name, slug)
        select workspace_id, 'Friends', 'friends' from crm.people
        where id = ${sqlLiteral(ada)}::uuid;
    `);
    const tagged = () =>
      databaseValue(`
        select string_agg(person.given_name, ',' order by person.given_name)
        from crm.person_tags carried
        join crm.people person on person.id = carried.person_id
        join crm.people ada on ada.workspace_id = person.workspace_id
        where ada.id = ${sqlLiteral(ada)}::uuid`);

    await page.goto("/app/people");
    await waitForIsland(page, "people-page");
    const select = page.getByRole("button", { exact: true, name: "Select" });
    const act = (name: string) =>
      page.getByRole("button", { exact: true, name });
    const tag = async (menu: string) => {
      await page.getByRole("combobox", { exact: true, name: menu }).click();
      await page.getByRole("option", { name: /^Friends/u }).click();
    };
    const names = page.getByRole("table").getByRole("cell").getByRole("link");
    await select.click();
    await page.getByRole("checkbox", { name: "Choose everybody shown" })
      .check();
    await page.getByRole("checkbox", { name: "Mary Somerville" }).uncheck();
    await expect(page.getByText("3 chosen")).toBeVisible();
    await expectAccessible(page);

    // Tagging keeps them chosen, so the next thing can be done for them.
    await tag("Add tag");
    await expect(page.getByText("Tagged 3 people.")).toBeVisible();
    expect(tagged()).toBe("Ada,Alan,Grace");
    await page.getByRole("checkbox", { name: "Alan Turing" }).uncheck();
    await tag("Remove tag");
    await expect(page.getByText("Took the tag off 2 people.")).toBeVisible();
    expect(tagged()).toBe("Alan");

    // Archived by mistake, they come back; then only Grace goes.
    await act("Archive").click();
    await expect(names).toHaveText(["Alan Turing", "Mary Somerville"]);
    await act("Undo").click();
    await expect(names).toHaveCount(4);
    await select.click();
    await page.getByText("Grace Hopper").click();
    await act("Archive").click();
    await expect(names).toHaveCount(3);

    // Mary is archived in another tab: she stays, and the reason is named.
    await select.click();
    await page.getByRole("checkbox", { name: "Choose everybody shown" })
      .check();
    expect(
      (await page.request.post(`${origin}/api/v1/people/bulk`, {
        data: { action: "archive", personIds: [mary] },
        headers: { origin },
      })).status(),
    ).toBe(200);
    await tag("Add tag");
    await expect(page.getByRole("alert")).toContainText(
      "Mary Somerville: archived",
    );
    await page.keyboard.press("Escape");
    await expect(select).toBeFocused();

    await page.goto("/app/people/archived");
    await waitForIsland(page, "people-page");
    await expect(names).toHaveText(["Grace Hopper", "Mary Somerville"]);
    await select.click();
    await page.getByRole("checkbox", { name: "Grace Hopper" }).check();
    await act("Restore").click();
    await expect(names).toHaveText(["Mary Somerville"]);

    await page.goto("/app/people");
    await waitForIsland(page, "people-page");
    await select.click();
    await page.getByRole("checkbox", { name: "Ada Lovelace" }).check();
    await page.getByRole("checkbox", { name: "Alan Turing" }).check();
    const saved = page.waitForEvent("download");
    await act("More").click();
    await page.getByRole("menuitem", { name: "Save as contact cards" }).click();
    const card = await readFile((await (await saved).path())!, "utf8");
    expect(card.match(/^FN:.*$/gmu)?.map((line) => line.trim())).toEqual([
      "FN:Ada Lovelace",
      "FN:Alan Turing",
    ]);

    // Deleting is for good, so it wants a word first.
    await act("More").click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete 2 people?" });
    await dialog.getByRole("textbox").fill("delete");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Delete 2 people" }).click();
    await expect(names).toHaveText(["Grace Hopper"]);
    expect(
      databaseValue(`
        select count(*)::text from crm.people
        where deleted_at is not null and workspace_id =
          (select workspace_id from crm.people where id = ${
        sqlLiteral(ada)
      }::uuid)`),
    ).toBe("2");
  },
);
