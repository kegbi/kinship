import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { registerVerified } from "./support/api.ts";
import { ageSessions, database } from "./support/database.ts";
import { origin, password } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { signInAcceptingCompliance } from "./support/sign-in.ts";

async function registerAndSignIn(
  page: Page,
  request: APIRequestContext,
  email: string,
  workspaceName: string,
): Promise<string> {
  await registerVerified(request, {
    email,
    firstName: "Lifecycle",
    lastName: "Member",
    workspaceName,
  }, bareToken);
  await signInAcceptingCompliance(page, email);
  return database(
    `select w.id from crm.workspaces w join crm.workspace_members wm on wm.workspace_id = w.id join crm.users u on u.id = wm.user_id where u.email = '${email}' and wm.role = 'owner' and wm.status = 'active' order by w.created_at limit 1`,
    true,
  );
}

function addBackupOwner(workspaceId: string): void {
  const backupEmail = `backup-${crypto.randomUUID()}@example.test`;
  database(`with backup as (
    insert into crm.users (email, first_name, last_name, status, email_verified_at)
    values ('${backupEmail}', 'Backup', 'Owner', 'active', now()) returning id
  ) insert into crm.workspace_members
    (workspace_id, user_id, role, status, joined_at, created_at, updated_at)
    select '${workspaceId}'::uuid, id, 'owner', 'active', now(), now(), now()
    from backup`);
}

test("[AUTH-005] leaves a workspace or deletes personal identity safely", {
  annotation: [{ type: "flow", description: "AUTH-005" }, {
    type: "leaf",
    description: "APP-009C",
  }],
}, async ({ browserName, page, request }) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(20_000);

  const leavingEmail = `leave-${browserName}-${Date.now()}@example.test`;
  const leavingWorkspace = await registerAndSignIn(
    page,
    request,
    leavingEmail,
    "Leave circle",
  );
  await page.goto("/app/settings/profile");
  await expect(page.locator("body")).toHaveAttribute(
    "data-page-id",
    "settings.profile",
  );
  const leave = page.getByRole("button", { name: "Leave this workspace" });
  await leave.click();
  // Nobody else could manage the workspace.
  await expect(page.getByRole("dialog", { name: "You can’t leave yet" }))
    .toContainText("Leave circle");
  await page.keyboard.press("Escape");

  addBackupOwner(leavingWorkspace);
  await leave.click();
  const leaving = page.getByRole("alertdialog");
  await leaving.getByLabel("Type LEAVE Leave circle to confirm").fill(
    "LEAVE Leave circle",
  );
  // REL-137: a session created minutes ago has just authenticated, so leaving
  // asks for no password.
  await expect(leaving.getByLabel("Current password")).toHaveCount(0);
  await leaving.getByRole("button", { name: "Leave this workspace" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
  expect(database(
    `select count(*) from crm.workspace_members wm join crm.users u on u.id = wm.user_id where u.email = '${leavingEmail}' and wm.status = 'active'`,
    true,
  )).toBe("0");

  const deletingEmail = `delete-${browserName}-${Date.now()}@example.test`;
  const deletingWorkspace = await registerAndSignIn(
    page,
    request,
    deletingEmail,
    "Delete circle",
  );
  addBackupOwner(deletingWorkspace);
  // Past three hours the form asks for the current password (REL-137).
  ageSessions(deletingEmail, 4);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/app/settings/profile");
  await page.getByRole("button", { name: "Delete your account" }).click();
  const deleting = page.getByRole("alertdialog");
  await deleting.getByLabel(`Type DELETE ${deletingEmail} to confirm`).fill(
    `DELETE ${deletingEmail}`,
  );
  const currentPassword = deleting.getByLabel("Current password");
  await currentPassword.fill("wrong password");
  const confirm = deleting.getByRole("button", { name: "Delete your account" });
  await confirm.click();
  await expect(deleting.getByRole("alert")).toBeVisible();
  await expectAccessible(page);

  await currentPassword.fill(password);
  await confirm.click();
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
  expect(database(
    `select status || ':' || (password_hash is null)::text from crm.users where email = 'deleted+' || id::text || '@invalid.kinship.local' and id in (select user_id from crm.workspace_members where workspace_id = '${deletingWorkspace}'::uuid and status = 'left')`,
    true,
  )).toBe("deleted:true");
  expect((await page.request.get(`${origin}/api/v1/session`)).status()).toBe(
    401,
  );
});
