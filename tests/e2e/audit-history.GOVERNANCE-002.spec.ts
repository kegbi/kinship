import { expect, test } from "./support/test.ts";
import { randomUUID } from "node:crypto";
import { registerVerified } from "./support/api.ts";
import { database, sqlLiteral } from "./support/database.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { signIn } from "./support/sign-in.ts";
import { createPersonThroughUi } from "./support/directory.ts";
import {
  choosePersonAction,
  openPerson,
  openPersonMenu,
} from "./support/profile.ts";

test(
  "[GOVERNANCE-002] reads who changed what about a person and in the workspace",
  {
    annotation: { type: "flow", description: "GOVERNANCE-002" },
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const email = `audit-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Audit",
      lastName: "Owner",
      workspaceName: "Audit circle",
    }, bareToken);
    await signIn(page, email);
    const profilePath = await createPersonThroughUi(page, "Ada", "Lovelace");
    const personId = profilePath.split("/").at(-1)!;
    const context = database(
      `select workspace.id::text || '|' || member.id::text
      from crm.workspaces workspace
      join crm.users account on account.id = workspace.created_by_user_id
      join crm.workspace_members member on member.workspace_id = workspace.id
        and member.user_id = account.id
      where account.email = ${sqlLiteral(email)}`,
      true,
    ).split("|");
    const workspaceId = context[0]!;
    const memberId = context[1]!;
    const stored = Array.from({ length: 22 }, (_, index) => {
      const id = randomUUID();
      return `('${id}'::uuid, '${workspaceId}'::uuid, '${memberId}'::uuid,
      '${personId}'::uuid, 'person', '${personId}'::uuid,
      'people.person-updated',
      '{"section":"contact-methods","password":"hidden-${index}"}'::jsonb,
      '2026-08-${String(16 - Math.floor(index / 12)).padStart(2, "0")}T${
        String(23 - index % 12).padStart(2, "0")
      }:00:00Z'::timestamptz,
      now())`;
    }).join(",");
    database(`insert into crm.audit_events
    (id, workspace_id, actor_member_id, person_id, subject_type, subject_id,
      action, payload, occurred_at, created_at) values ${stored};`);

    await choosePersonAction(page, "History of changes");
    await expect(page).toHaveURL(new RegExp(`${personId}/audit$`));
    const events = page.locator("#history-events li");
    const what = page.getByRole("combobox", { name: "What" });
    await what.selectOption("people.person-updated");
    await page.getByRole("combobox", { name: "When" }).selectOption("between");
    await page.getByLabel("From").fill("2026-08-01");
    await page.getByLabel("Until").fill("2026-08-31");
    await expect(events).toHaveCount(20);
    await expect(events.first()).toContainText(
      "You changed Ada Lovelace’s name or details",
    );
    // Neither what was withheld nor an identifier is ever shown.
    await expect(page.locator("#main-content")).not.toContainText(
      /hidden-|[0-9a-f]{8}-/,
    );
    await page.getByRole("button", { name: "Show earlier" }).click();
    await expect(events).toHaveCount(22);
    await expect(page.locator(".crumb")).toHaveText("Ada Lovelace");
    await expect(page.locator(".crumb")).toHaveAttribute("href", profilePath);

    await page.goto("/app/settings/audit");
    await page.getByRole("combobox", { name: "About: anyone" }).click();
    await page.getByRole("option", { name: "Ada Lovelace" }).click();
    await page.getByRole("button", { name: "Done by: anyone" }).click();
    await page.getByRole("menuitemradio", { name: "You" }).click();
    await what.selectOption("people.person-updated");
    await expect(events).toHaveCount(20);
    await expect(events.first()).toContainText("You changed Ada Lovelace’s");
    await expectAccessible(page);

    database(`update crm.workspace_members set role = 'member'
    where id = '${memberId}'::uuid`);
    for (const address of ["/app/settings/audit", `${profilePath}/audit`]) {
      await page.goto(address);
      await expect(page.locator("#access-state")).toContainText(
        "You can’t open this page",
      );
      await expect(page.locator("#protected-shell")).toBeHidden();
    }
    await expectAccessible(page);
    await openPerson(page, personId);
    const menu = await openPersonMenu(page);
    await expect(menu.getByRole("menuitem", { name: "Report by year" }))
      .toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "History of changes" }))
      .toHaveCount(0);
  },
);
