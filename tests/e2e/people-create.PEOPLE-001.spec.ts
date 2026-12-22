import { expect, test } from "./support/test.ts";
import { randomUUID } from "node:crypto";
import { settlePersonWorkspace } from "./support/navigation.ts";
import { registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { origin, sessionCookieName } from "./support/env.ts";
import { waitForIsland } from "./support/islands.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { openAdd } from "./support/shell.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[PEOPLE-001] creates a person in the active workspace",
  { annotation: { type: "flow", description: "PEOPLE-001" } },
  async ({ browserName, context, page, request }) => {
    test.setTimeout(150_000);
    const email = `people-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "People",
      lastName: "Writer",
      workspaceName: "People circle",
    });
    await signIn(page, email);
    await openAdd(page, "Person");
    await expect(page).toHaveURL(/\/app\/people\/new$/);
    await expect(page.locator("body")).toHaveAttribute(
      "data-page-id",
      "people.create",
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Add a person" }),
    ).toBeVisible();
    await waitForIsland(page, "people-create");
    await expectAccessible(page);
    const add = page.getByRole("button", { name: "Add person", exact: true });

    // Nobody can be added without a name.
    await add.click();
    await expect(page.getByLabel("First name")).toBeFocused();
    await expect(page.getByRole("alert")).toBeVisible();

    // A last name is enough. How often to be in touch and an address go with
    // it, and the form is empty again for the next person.
    await page.getByLabel("Last name").fill("Unknown-first-name");
    await page.getByLabel("Phone or email").fill("unknown@example.test");
    await page.getByRole("button", { name: "Every 2 weeks" }).click();
    await page.getByRole("button", { name: "Add and start another" }).click();
    await expect(page.getByRole("link", { name: "Unknown-first-name" }))
      .toBeVisible();
    await expect(page).toHaveURL(/\/app\/people\/new$/);
    await expect(page.getByLabel("Last name")).toHaveValue("");
    await expect(page.getByLabel("First name")).toBeFocused();

    await page.getByLabel("First name").fill("Ada");
    await page.getByLabel("Last name").fill("Lovelace");
    await add.click();
    await expect(page).toHaveURL(/\/app\/people\/[0-9a-f-]+$/);
    await settlePersonWorkspace(page);
    const canonicalPersonUrl = page.url();
    await expect(page.locator("body")).toHaveAttribute(
      "data-page-id",
      "people.profile",
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Ada Lovelace" }),
    ).toBeVisible();
    await expectAccessible(page);

    await page.reload();
    await expect(page).toHaveURL(canonicalPersonUrl);
    await expect(
      page.getByRole("heading", { level: 1, name: "Ada Lovelace" }),
    ).toBeVisible();

    const direct = await context.newPage();
    await direct.goto(canonicalPersonUrl);
    await expect(
      direct.getByRole("heading", { level: 1, name: "Ada Lovelace" }),
    ).toBeVisible();
    await direct.close();

    // A name that is taken, however it is written, is a question first. It
    // comes with the address, as the search passes on a name it did not find.
    await page.goto("/app/people/new?givenName=ada&familyName=lovelace");
    await waitForIsland(page, "people-create");
    await add.click();
    const question = page.getByRole("group", { name: /is already here/ });
    await expect(question.getByRole("link", { name: "Open Ada Lovelace" }))
      .toHaveAttribute("href", new URL(canonicalPersonUrl).pathname);
    await expectAccessible(page);
    await question.getByRole("button", { name: "Add anyway" }).click();
    await expect(page).toHaveURL(/\/app\/people\/[0-9a-f-]+$/);
    await settlePersonWorkspace(page);

    const workspaceId = databaseValue(
      `select w.id::text from crm.workspaces w join crm.users u on u.id = w.created_by_user_id where u.email = ${
        sqlLiteral(email)
      }`,
    );
    const foreignWorkspaceId = randomUUID();
    const foreignPersonId = randomUUID();
    databaseSql(
      `insert into crm.workspaces (id, name, status) values ('${foreignWorkspaceId}'::uuid, 'Foreign circle', 'active'); insert into crm.people (id, workspace_id, given_name) values ('${foreignPersonId}'::uuid, '${foreignWorkspaceId}'::uuid, 'Foreign person')`,
    );
    const sessionCookie = (await context.cookies()).find((cookie) =>
      cookie.name === sessionCookieName
    );
    expect(sessionCookie).toBeTruthy();
    const crossed = await request.post(`${origin}/api/v1/people`, {
      data: { givenName: "Crossed", isPartial: false },
      headers: {
        cookie: `${sessionCookieName}=${sessionCookie!.value}`,
        origin,
        "X-Workspace-Id": foreignWorkspaceId,
      },
    });
    expect(crossed.status()).toBe(401);
    const foreignRead = await request.get(
      `${origin}/api/v1/people/${foreignPersonId}`,
      {
        headers: {
          cookie: `${sessionCookieName}=${sessionCookie!.value}`,
          "X-Workspace-Id": workspaceId,
        },
      },
    );
    expect(foreignRead.status()).toBe(404);
    for (const id of [foreignPersonId, randomUUID()]) {
      await page.goto(`/app/people/${id}`);
      await expect(
        page.getByRole("heading", { level: 1, name: "Nobody here" }),
      ).toBeVisible();
    }
    expect(databaseValue(
      `select count(*)::text from crm.people where workspace_id = '${workspaceId}'::uuid`,
    )).toBe("3");
    expect(databaseValue(
      `select count(*)::text from crm.people where workspace_id = '${foreignWorkspaceId}'::uuid`,
    )).toBe("1");
    expect(databaseValue(
      `select count(*)::text from crm.people where workspace_id = '${foreignWorkspaceId}'::uuid and id = '${foreignPersonId}'::uuid`,
    )).toBe("1");
    expect(databaseValue(
      `select concat_ws(' ', person.is_partial, cadence.interval_count, cadence.interval_unit, method.value)
        from crm.people person
        join crm.stay_in_touch_cadences cadence on cadence.person_id = person.id
        join crm.person_contact_methods method on method.person_id = person.id
        where person.workspace_id = '${workspaceId}'::uuid and person.given_name = '' and person.family_name = 'Unknown-first-name'`,
    )).toBe("t 2 week unknown@example.test");
    expect(databaseValue(
      `select count(*)::text from crm.audit_events where workspace_id = '${workspaceId}'::uuid and action = 'people.person-created' and person_id = subject_id`,
    )).toBe("3");
  },
);
