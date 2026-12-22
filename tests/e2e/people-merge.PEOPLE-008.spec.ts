import { randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { registerVerified } from "./support/api.ts";
import { database, databaseValue, sqlLiteral } from "./support/database.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { settlePersonWorkspace } from "./support/navigation.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { choosePersonAction } from "./support/profile.ts";
import { submitSignIn } from "./support/sign-in.ts";

/** Posts `data` to the API as the signed-in page, expecting `status`. */
async function post(
  request: APIRequestContext,
  path: string,
  data: Readonly<Record<string, unknown>>,
  status = 201,
): Promise<Record<string, unknown>> {
  const response = await request.post(`${origin}${path}`, {
    data,
    headers: { origin },
  });
  expect(response.status(), `${path} answers ${status}`).toBe(status);
  return await response.json() as Record<string, unknown>;
}

/** A person, created even when the name is taken, as the member would. */
async function person(
  request: APIRequestContext,
  givenName: string,
  familyName: string,
): Promise<string> {
  const body = await post(request, "/api/v1/people", {
    duplicateOverride: true,
    familyName,
    givenName,
    isPartial: false,
  });
  return (body.person as { id: string }).id;
}

/** Opens the People page with `go`; it finds nobody who is in there twice. */
async function expectNobodyTwice(
  page: Page,
  go: () => Promise<unknown>,
): Promise<void> {
  const answered = page.waitForResponse("**/api/v1/people/duplicates");
  await go();
  expect((await (await answered).json()).pairs).toEqual([]);
  await expect(page.getByRole("button", { name: "Take a look" }))
    .toHaveCount(0);
}

test(
  "[PEOPLE-008] reviews possible duplicates and merges two people into one",
  {
    annotation: [{ type: "flow", description: "PEOPLE-008" }, {
      type: "leaf",
      description: "GAP-049",
    }],
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(300_000);
    page.setDefaultTimeout(15_000);
    const email = `merge-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Merge",
      lastName: "Keeper",
      workspaceName: "Merge circle",
    }, bareToken);
    await submitSignIn(page, email);
    const api = page.request;
    const primary = await person(api, "Ada", "Lovelace");
    const duplicate = await person(api, "Ada", "Lovelace");
    const charles = await person(api, "Charles", "Babbage");
    const mary = await person(api, "Mary", "Somerville");
    const workspaceId = databaseValue(
      `select workspace_id::text from crm.people where id = ${
        sqlLiteral(primary)
      }::uuid`,
    );
    const relationshipType = databaseValue(
      `select id::text from crm.relationship_types where workspace_id = ${
        sqlLiteral(workspaceId)
      }::uuid order by sort_order, id limit 1`,
    );
    const emailType = databaseValue(
      `select id::text from crm.contact_method_types where workspace_id = ${
        sqlLiteral(workspaceId)
      }::uuid and name = 'Email'`,
    );
    // The same email address on both records is the second reason to pair them.
    database(`
      insert into crm.person_contact_methods (person_id, type_id, value, is_primary, workspace_id)
        values ('${primary}'::uuid, '${emailType}'::uuid, 'ada@example.test', true, (select scope.workspace_id from crm.people scope where scope.id = '${primary}'::uuid)),
          ('${duplicate}'::uuid, '${emailType}'::uuid, 'ADA@example.test', true, (select scope.workspace_id from crm.people scope where scope.id = '${duplicate}'::uuid));
    `);
    for (
      const [personId, note, date, related] of [
        [primary, "Wrote the first program.", {
          kind: "birthday",
        }, charles],
        [duplicate, "Translated Menabrea's paper.", {
          kind: "custom",
          label: "Notes published",
        }, mary],
      ] as const
    ) {
      await post(api, "/api/v1/interactions", {
        body: note,
        kind: "note",
        personId,
        requestId: randomUUID(),
      });
      await post(api, `/api/v1/people/${personId}/dates`, {
        day: 10,
        isAgeBased: false,
        isYearApproximate: false,
        month: 12,
        precision: "month_day",
        ...date,
      });
      await post(api, `/api/v1/people/${personId}/relationships`, {
        relationshipTypeId: relationshipType,
        targetPersonId: related,
      });
    }
    // Both have a birthday, and only one can stay: the confirmation says which.
    await post(api, `/api/v1/people/${duplicate}/dates`, {
      day: 12,
      isAgeBased: false,
      isYearApproximate: false,
      kind: "birthday",
      month: 3,
      precision: "month_day",
    });

    // The People page says that somebody may be in here twice, and who.
    await page.goto("/app/people");
    const look = page.getByRole("button", { name: "Take a look" });
    await look.click();
    const pairs = page.getByRole("dialog", { name: "The same person twice?" });
    await expect(pairs.getByRole("listitem")).toContainText(
      "Same name and email address",
    );
    await expectAccessible(page);

    // Merging asks who stays, and says what moves, where the two differ, and
    // that it is final.
    await pairs.getByRole("button", {
      name: "Merge Ada Lovelace and Ada Lovelace",
    }).click();
    const dialog = page.getByRole("dialog", { name: "Merge two people" });
    const stays = dialog.getByRole("radio", { name: /added first/ });
    await expect(stays).toBeChecked();
    await expect(stays).toBeFocused();
    await expect(dialog).toContainText(/\d+ things move to Ada Lovelace/);
    await expect(dialog.getByRole("listitem")).toContainText(
      /Birthday.*10 December.*12 March/,
    );
    await expect(dialog.getByText("This can’t be undone.")).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Merge", exact: true }).click();

    // The member lands on the primary, which now holds everything.
    await expect(page).toHaveURL(new RegExp(`/app/people/${primary}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Ada Lovelace" }))
      .toBeVisible();
    const holds = async (block: string, ...words: readonly string[]) => {
      const region = page.getByRole("region", { name: block });
      for (const word of words) await expect(region).toContainText(word);
    };
    await holds(
      "History",
      "Wrote the first program.",
      "Translated Menabrea's paper.",
    );
    await holds("Dates", "December 10", "Notes published");
    await holds("Family and friends", "Charles Babbage", "Mary Somerville");
    await holds("Contact", "ada@example.test");
    expect(databaseValue(
      `select count(*)::text from crm.person_contact_methods where person_id = ${
        sqlLiteral(primary)
      }::uuid`,
    )).toBe("1");
    expect(databaseValue(
      `select action || ':' || (payload->>'duplicateId') from crm.audit_events
        where person_id = ${
        sqlLiteral(primary)
      }::uuid and action = 'people.person-merged'`,
    )).toBe(`people.person-merged:${duplicate}`);

    // The duplicate is gone, and nothing is left to review.
    await settlePersonWorkspace(page);
    await page.goto(`/app/people/${duplicate}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Nobody here" }),
    ).toBeVisible();
    await expectNobodyTwice(page, () => page.goto("/app/people"));

    // From a person's menu the dialog finds the other person first, and a
    // stale revision is refused without changing anything.
    const grace = await person(api, "Grace", "Hopper");
    const graceAgain = await person(api, "Grace", "Hopper");
    await page.goto(`/app/people/${grace}`);
    await expect(page.getByRole("heading", { level: 1, name: "Grace Hopper" }))
      .toBeVisible();
    await choosePersonAction(page, "Merge with another person…");
    const menuDialog = page.getByRole("dialog", { name: "Merge two people" });
    await menuDialog.getByRole("button", { name: "Grace Hopper" }).click();
    await expect(menuDialog.getByRole("radio").first()).toBeChecked();
    const merge = menuDialog.getByRole("button", {
      name: "Merge",
      exact: true,
    });
    await expect(merge).toBeEnabled();
    database(
      `update crm.people set updated_at = updated_at + interval '1 second' where id = ${
        sqlLiteral(grace)
      }::uuid`,
    );
    await merge.click();
    await expect(menuDialog.getByRole("alert")).toContainText("changed");
    expect(databaseValue(
      `select count(*)::text from crm.people where id = ${
        sqlLiteral(graceAgain)
      }::uuid and deleted_at is null`,
    )).toBe("1");
    await menuDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(menuDialog).toBeHidden();
    await settlePersonWorkspace(page);

    // REL-064: two people who really are different are kept apart, and nobody
    // is asked about them again.
    await page.goto("/app/people");
    await look.click();
    await pairs.getByRole("button", {
      name: "They’re different: Grace Hopper and Grace Hopper",
    }).click();
    await pairs.getByRole("button", { name: "Done" }).click();
    await expect(pairs).toBeHidden();
    await expect(look).toHaveCount(0);
    const [low, high] = [grace, graceAgain].sort();
    expect(databaseValue(
      `select person_low_id::text || ' ' || person_high_id::text
        from crm.person_duplicate_dismissals where workspace_id = ${
        sqlLiteral(workspaceId)
      }::uuid`,
    )).toBe(`${low} ${high}`);
    await expectNobodyTwice(page, () => page.reload());
  },
);
