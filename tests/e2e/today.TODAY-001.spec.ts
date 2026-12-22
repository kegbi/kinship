import { expect, test } from "./support/test.ts";
import { createPerson, post, registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { waitForIsland } from "./support/islands.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { submitSignIn } from "./support/sign-in.ts";

const annotation = [{ type: "flow", description: "TODAY-001" }];
const DAY_MS = 86_400_000;

const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

test(
  "[TODAY-001] moves the day along from one page",
  { annotation },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    const email = `today-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Today",
      lastName: "Reviewer",
      workspaceName: "Today circle",
    }, bareToken);
    await submitSignIn(page, email);
    const ada = await createPerson(page.request, {
      givenName: "Ada",
      familyName: "Lovelace",
    });
    const grace = await createPerson(page.request, {
      givenName: "Grace",
      familyName: "Hopper",
    });
    for (
      const [title, days] of [
        ["Return the book", -2],
        ["Plan the visit", 2],
        ["Renew the passport", 14],
      ] as const
    ) {
      await post(page.request, "/tasks", {
        requestId: crypto.randomUUID(),
        dueAt: inDays(days).toISOString(),
        personId: ada,
        title,
      });
    }
    await post(page.request, "/interactions", {
      requestId: crypto.randomUUID(),
      body: "Prefers short letters.",
      isFavorited: true,
      kind: "note",
      personId: grace,
    });
    await post(page.request, "/stay-in-touch-cadences", {
      requestId: crypto.randomUUID(),
      intervalCount: 2,
      intervalUnit: "month",
      personId: ada,
    });
    // Only time makes somebody late, a birthday near, or an email fail.
    const tomorrow = sqlLiteral(inDays(1).toISOString().slice(0, 10));
    const yesterday = sqlLiteral(inDays(-1).toISOString());
    databaseSql(`
      update crm.stay_in_touch_cadences set next_due_at = now() - interval '3 days'
        where person_id = ${sqlLiteral(ada)}::uuid;
      insert into crm.person_dates (person_id, kind, month, day, precision, workspace_id)
        select id, 'birthday', extract(month from ${tomorrow}::date),
          extract(day from ${tomorrow}::date), 'month_day', workspace_id
        from crm.people where id = ${sqlLiteral(grace)}::uuid;
      with reminder as (
        insert into crm.reminders (workspace_id, person_id, target_kind, title, anchor_on, created_by_member_id)
        select person.workspace_id, person.id, 'person', 'Send the notes', ${yesterday}::date, member.id
        from crm.people person
        join crm.workspace_members member on member.workspace_id = person.workspace_id
        where person.id = ${sqlLiteral(ada)}::uuid
        returning id, workspace_id, created_by_member_id
      )
      insert into crm.reminder_occurrences (reminder_id, member_id, occurs_on, deliver_at, channel, status, attempt_count, title_snapshot, workspace_id)
        select id, created_by_member_id, ${yesterday}::date, ${yesterday}::timestamptz, 'email', 'failed', 1, 'Send the notes', workspace_id
        from reminder;
    `);

    await page.goto("/app");
    await waitForIsland(page, "today-page");
    const agenda = page.getByRole("region", { name: "Agenda" });
    await expect(page.getByText(/^Two things are late\. Grace Hopper has a/u))
      .toBeVisible();
    await expect(agenda.getByText("Grace Hopper’s birthday")).toBeVisible();
    await expect(agenda.getByRole("link", { name: /^Renew the passport by/u }))
      .toBeVisible();
    await expect(page.getByRole("region", { name: "Pinned notes" }))
      .toContainText("Prefers short letters.");
    await expectAccessible(page);

    // What is done, and what never arrived, leave the count.
    await agenda.getByLabel("Done: Return the book").click();
    await agenda.getByRole("button", { name: "Dismiss: Send the notes" })
      .click();
    await expect(page.getByText(/^Nothing is due today\. Grace/u))
      .toBeVisible();
    expect(databaseValue(`
      select (select status from crm.tasks where title = 'Return the book' and person_id = ${
      sqlLiteral(ada)
    }::uuid) || ' ' || occurrence.status
      from crm.reminder_occurrences occurrence
      join crm.reminders reminder on reminder.id = occurrence.reminder_id
      where reminder.person_id = ${sqlLiteral(ada)}::uuid`))
      .toBe("completed skipped");

    // Somebody whose turn has come leaves the list once they are heard from.
    const turn = page.getByRole("region", { name: "Time to reach out" });
    await expect(turn).toContainText("3 days late");
    await turn.getByRole("button", { name: "Log contact with Ada Lovelace" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Log contact" });
    await dialog.getByRole("textbox").first().fill("Asked about the engine.");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(turn).toBeHidden();
    const lately = page.getByRole("region", { name: "Lately" });
    await expect(lately.getByRole("listitem").first())
      .toContainText("Ada Lovelace Asked about the engine.");

    // On a phone the same page needs no scrolling sideways.
    await page.setViewportSize({ height: 844, width: 390 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await lately.getByRole("link", { name: "Grace Hopper" }).click();
    await expect(page).toHaveURL(`/app/people/${grace}?section=notes`);
  },
);
