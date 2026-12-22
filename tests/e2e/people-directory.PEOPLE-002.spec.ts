import type { Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { origin } from "./support/env.ts";
import { waitForIsland } from "./support/islands.ts";
import { bareToken } from "./support/mail.ts";
import { settlePersonWorkspace } from "./support/navigation.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { submitSignIn } from "./support/sign-in.ts";

/** Everybody the list shows, in its order. */
const names = (page: Page) =>
  page.getByRole("table").getByRole("cell").getByRole("link");

test(
  "[PEOPLE-002] [PEOPLE-010] finds people by name, star, turn, tag, and order",
  {
    annotation: [
      { type: "flow", description: "PEOPLE-002" },
      { type: "flow", description: "PEOPLE-010" },
    ],
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const email = `people-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "People",
      lastName: "Reader",
      workspaceName: "People circle",
    }, bareToken);
    await submitSignIn(page, email);
    const person = (givenName: string, familyName: string) =>
      createPerson(page.request, { familyName, givenName });
    const ada = await person("Ada", "Lovelace");
    const grace = await person("Grace", "Hopper");
    const alan = await person("Alan", "Turing");
    const harriet = await person("Harriet", "Tubman");
    const elsewhere = crypto.randomUUID();
    const workspace = databaseValue(
      `select workspace_id::text from crm.people where id = ${
        sqlLiteral(ada)
      }::uuid`,
    );
    // Sixty more take the list past its first page; another workspace has
    // somebody and a tag of its own.
    databaseSql(`
      insert into crm.people (workspace_id, given_name, family_name)
        select ${
      sqlLiteral(workspace)
    }::uuid, 'Person', 'Number ' || lpad(n::text, 2, '0')
        from generate_series(1, 60) n;
      update crm.people set archived_at = now() where id = ${
      sqlLiteral(harriet)
    }::uuid;
      with tag as (
        insert into crm.tags (workspace_id, name, slug)
        values (${
      sqlLiteral(workspace)
    }::uuid, 'Friends', 'friends') returning id, workspace_id
      )
      insert into crm.person_tags (person_id, tag_id, workspace_id)
        select person.id, tag.id, tag.workspace_id from tag, crm.people person
        where person.id in (${sqlLiteral(ada)}::uuid, ${
      sqlLiteral(grace)
    }::uuid);
      insert into crm.calls (workspace_id, person_id, called_at) values
        (${sqlLiteral(workspace)}::uuid, ${
      sqlLiteral(grace)
    }::uuid, now() - interval '1 day'),
        (${sqlLiteral(workspace)}::uuid, ${
      sqlLiteral(alan)
    }::uuid, now() - interval '9 days');
      insert into crm.stay_in_touch_cadences (workspace_id, person_id, interval_count, interval_unit, next_due_at)
        values (${sqlLiteral(workspace)}::uuid, ${
      sqlLiteral(alan)
    }::uuid, 1, 'week', now() - interval '2 days');
      insert into crm.workspaces (id, name, status)
        values (${sqlLiteral(elsewhere)}::uuid, 'Another circle', 'active');
      insert into crm.people (workspace_id, given_name, family_name)
        values (${sqlLiteral(elsewhere)}::uuid, 'Ada', 'Elsewhere');
      insert into crm.tags (workspace_id, name, slug)
        values (${sqlLiteral(elsewhere)}::uuid, 'Private', 'private');
    `);

    // A star on her page puts Ada under Starred.
    await page.goto(`/app/people/${ada}`);
    const star = page.getByRole("button", { exact: true, name: "Star" });
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "true");
    await settlePersonWorkspace(page);
    await page.goto("/app/people");
    await waitForIsland(page, "people-page");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "People 63",
    );
    await expectAccessible(page);
    await page.getByRole("button", { exact: true, name: "Starred" }).click();
    await expect(names(page)).toHaveText(["Ada Lovelace"]);
    await page.getByRole("button", { name: "Everyone" }).click();

    // It is Alan's turn; the last contact is what says so.
    await page.getByRole("button", { name: "Time to reach out 1" }).click();
    await expect(names(page)).toHaveText(["Alan Turing"]);
    await expect(page.getByRole("cell", { name: "9 days ago (2 days late)" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Everyone" }).click();

    // Only this workspace's tags and people can be found.
    await page.getByRole("combobox", { name: "Tag" }).click();
    const finder = page.getByRole("combobox", { name: "Find a tag" });
    await expect(page.getByRole("option", { name: /^Friends/u }))
      .toContainText("2");
    await finder.fill("Private");
    await expect(page.getByText("No tag by that name.")).toBeVisible();
    await finder.fill("Friends");
    await page.getByRole("option", { name: "Friends" }).click();
    await expect(names(page)).toHaveText(["Ada Lovelace", "Grace Hopper"]);
    await page.getByRole("button", { name: "Everyone" }).click();
    const search = page.getByRole("searchbox", { name: "Find by name" });
    await search.fill("ada");
    await expect(names(page)).toHaveText(["Ada Lovelace"]);
    await expect(page).toHaveURL(/\?search=ada$/);
    await search.fill("");

    // The newest contact first, whoever is starred before them.
    const order = page.getByRole("button", { name: /^Sort by/u });
    await order.click();
    await page.getByRole("menuitemradio", { name: "Last contact" }).click();
    await expect(names(page).first()).toHaveText("Grace Hopper");
    await order.click();
    await page.getByRole("menuitemcheckbox", { name: "Starred first" }).click();
    await expect(names(page).first()).toHaveText("Ada Lovelace");
    await expect(names(page).nth(2)).toHaveText("Alan Turing");

    // The rest comes as the end of the list comes near.
    await expect(names(page)).toHaveCount(50);
    await page.getByRole("link", { name: "Archived people" })
      .scrollIntoViewIfNeeded();
    await expect(names(page)).toHaveCount(63);

    await page.getByRole("link", { name: "Archived people" }).click();
    await expect(page).toHaveURL(/\/app\/people\/archived$/);
    await expect(names(page)).toHaveText(["Harriet Tubman"]);
    await expectAccessible(page);
    expect(
      (await page.request.get(
        `${origin}/api/v1/people?search=Elsewhere`,
      ).then((answer) => answer.json())).people,
    ).toEqual([]);
  },
);
