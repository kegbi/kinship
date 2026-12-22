import { randomUUID } from "node:crypto";
import { expect, test } from "./support/test.ts";
import { createPerson, post, registerVerified } from "./support/api.ts";
import { databaseValue, sqlLiteral } from "./support/database.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { openPerson } from "./support/profile.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[PEOPLE-003] reads everything about a person on one page",
  { annotation: { type: "flow", description: "PEOPLE-003" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(15_000);
    const email = `workspace-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Page",
      lastName: "Reader",
      workspaceName: "Reading circle",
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
    await post(page.request, "/tasks", {
      requestId: randomUUID(),
      personId: jane,
      title: "Bring the book back",
    });
    await post(page.request, `/people/${jane}/gifts`, {
      requestId: randomUUID(),
      name: "A scarf",
      status: "idea",
    });
    await post(page.request, "/interactions", {
      requestId: randomUUID(),
      body: "Talked about the move.",
      kind: "note",
      personId: jane,
    });
    const workspaceId = databaseValue(
      `select workspace_id::text from crm.people where id = ${
        sqlLiteral(jane)
      }::uuid`,
    );
    const ids = `'${workspaceId}'::uuid, '${jane}'::uuid`;
    databaseValue(`
      insert into crm.person_contact_methods (workspace_id, person_id, type_id, value)
        select ${ids}, id, 'jane@example.test' from crm.contact_method_types
        where workspace_id = '${workspaceId}'::uuid and name = 'Email';
      insert into crm.relationships (workspace_id, from_person_id, to_person_id, relationship_type_id)
        select ${ids}, '${john}'::uuid, id from crm.relationship_types
        where workspace_id = '${workspaceId}'::uuid and forward_label = 'sibling';
      insert into crm.person_occupations (workspace_id, person_id, title)
        values (${ids}, 'Product designer');
      insert into crm.life_events (workspace_id, person_id, name, year, month, precision)
        values (${ids}, 'Moved to Lisbon', 2021, 5, 'year_month')`);

    const calls: string[] = [];
    page.on("request", (sent) => {
      const { pathname, search } = new URL(sent.url());
      if (pathname.startsWith("/api/v1/")) calls.push(pathname + search);
    });
    await openPerson(page, jane);
    const block = (name: string) => page.getByRole("region", { name });
    for (
      const [name, words] of [
        ["Contact", "jane@example.test"],
        ["Family and friends", "John Doe"],
        ["Work", "Product designer"],
        ["Coming up", "Bring the book back"],
        ["History", "Talked about the move."],
        ["History", "Moved to Lisbon"],
        ["Gifts and money", "A scarf"],
      ] as const
    ) await expect(block(name)).toContainText(words);
    // One read answers for the person; only what is long comes on its own.
    const own = `/api/v1/people/${jane}`;
    expect(calls.filter((call) => call.startsWith(`${own}?`))).toHaveLength(1);
    expect(
      calls.filter((call) =>
        /\/(?:facts|dates|relationships|reminders|tasks)\b/u.test(call)
      ),
    ).toEqual([]);
    await expectAccessible(page);

    // A history that does not come leaves the rest of the page as it is.
    const history = (url: URL) => url.pathname === `${own}/timeline`;
    await page.route(history, (route) => route.fulfill({ status: 503 }));
    await openPerson(page, jane);
    await expect(block("Contact")).toContainText("jane@example.test");
    await expect(block("History")).not.toContainText("Moved to Lisbon");
    await page.unroute(history);
    await block("History").getByRole("button", { name: "Try again" }).click();
    await expect(block("History")).toContainText("Moved to Lisbon");

    // A link to a section leads to it, narrowed to what it is about.
    await openPerson(page, jane, "life-events");
    await expect(page.getByRole("heading", { level: 2, name: "History" }))
      .toBeFocused();
    await expect(block("History")).toContainText("Moved to Lisbon");
    await expect(block("History")).not.toContainText("Talked about the move.");

    // What the workspace turned off says so to who has a link to it.
    databaseValue(`insert into crm.workspace_profile_modules
      (workspace_id, key, name, is_active)
      values ('${workspaceId}'::uuid, 'work', 'Work', false)
      on conflict (workspace_id, key) do update set is_active = false`);
    await openPerson(page, jane, "work");
    await expect(page.getByRole("main")).not.toContainText("Product designer");
    await page.getByRole("link", { name: "Turn it on" }).click();
    await expect(page).toHaveURL(/personalization\?section=profile-modules$/u);
  },
);
