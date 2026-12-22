import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { settlePersonWorkspace } from "./support/navigation.ts";
import { registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { saveNewPerson } from "./support/directory.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { addPersonDetail, saveDialog } from "./support/profile.ts";
import { answering } from "./support/questions.ts";
import { openMemberPopover } from "./support/shell.ts";
import { submitSignIn } from "./support/sign-in.ts";

/** Signs in the owner of a new workspace; answers both their IDs. */
async function signInOwner(
  page: Page,
  request: APIRequestContext,
  email: string,
): Promise<{ readonly userId: string; readonly workspaceId: string }> {
  await registerVerified(request, {
    email,
    firstName: "Workspace",
    lastName: "Owner",
    workspaceName: "Personalized circle",
  }, bareToken);
  await submitSignIn(page, email);
  const [userId, workspaceId] = databaseValue(
    `select u.id, w.id from crm.workspaces w join crm.users u on u.id = w.created_by_user_id where u.email = ${
      sqlLiteral(email)
    }`,
  ).split("|");
  return { userId: userId!, workspaceId: workspaceId! };
}

async function openList(page: Page, section: string): Promise<void> {
  await page.goto(`/app/settings/personalization?section=${section}`);
}

/** The rows of the open list; it is called what its chip is. */
function rows(page: Page, list: string): Locator {
  return page.getByRole("list", { name: list, exact: true })
    .getByRole("listitem");
}

/** Chooses `item` in the menu of the entry called `name`. */
async function choose(page: Page, name: string, item: string): Promise<void> {
  await page.getByRole("button", { name: `More for ${name}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

test(
  "[WORKSPACE-003] keeps a workspace's lists, and what is typed until it is saved or dropped",
  { annotation: { type: "flow", description: "WORKSPACE-003" } },
  async ({ browser, browserName, page, request }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const suffix = `${browserName}-${Date.now()}`;
    const { userId, workspaceId } = await signInOwner(
      page,
      request,
      `personalization-${suffix}@example.test`,
    );
    const otherWorkspaceId = databaseValue(`
      with workspace as (
        insert into crm.workspaces (name, created_by_user_id)
        values (${sqlLiteral("Another circle")}, ${sqlLiteral(userId)}::uuid)
        returning id
      ), member as (
        insert into crm.workspace_members (workspace_id, user_id, role, status, joined_at)
        select id, ${sqlLiteral(userId)}::uuid, 'owner', 'active', now()
        from workspace returning id, workspace_id
      ), settings as (
        insert into crm.workspace_settings (workspace_id)
        select id from workspace
      ), preferences as (
        insert into crm.member_preferences (member_id, workspace_id)
        select id, workspace_id from member
      )
      select id::text from workspace
    `);

    await openList(page, "tags");
    await expect(page.locator("body")).toHaveAttribute(
      "data-page-id",
      "settings.personalization",
    );
    const chip = (name: string) =>
      page.getByRole("navigation", { name: "Lists" })
        .getByRole("link", { name, exact: true });
    const name = page.getByLabel("Name", { exact: true });
    await expect(chip("Tags")).toHaveAttribute("aria-current", "true");
    await page.getByRole("button", { name: "Add a tag" }).click();
    await name.fill("Draft");
    await answering(page, "dismiss", () => chip("Genders").click());
    await expect(page).toHaveURL(/section=tags$/);
    await expect(name).toHaveValue("Draft");
    await answering(page, "accept", () => chip("Genders").click());
    await expect(page).toHaveURL(/section=gender-options$/);
    await page.getByRole("button", { name: "Add a gender" }).click();
    await name.fill("Draft");
    await answering(page, "dismiss", () => page.goBack());
    await expect(page).toHaveURL(/section=gender-options$/);
    await expect(name).toHaveValue("Draft");
    await answering(page, "accept", () => page.goBack());
    await expect(page).toHaveURL(/section=tags$/);

    await page.getByRole("button", { name: "Add a tag" }).click();
    await name.fill("Close friends");
    await name.press("Enter");
    await expect(rows(page, "Tags")).toHaveText([/Close friends/]);
    await page.getByRole("button", { name: "Add a tag" }).click();
    await name.fill(" close FRIENDS ");
    await name.press("Enter");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(name).toHaveValue(" close FRIENDS ");
    await name.press("Escape");

    // A workspace that does not open leaves this one, and the draft, as is.
    await choose(page, "Close friends", "Rename");
    await name.fill("Draft");
    const switchTo = async (id: string) => {
      await openMemberPopover(page);
      await page.getByLabel("Switch workspace").selectOption(id);
    };
    await page.route("**/api/v1/session", async (route) => {
      const asked = route.request().headers()["x-workspace-id"];
      if (asked !== otherWorkspaceId) return await route.continue();
      await route.fulfill({
        contentType: "application/problem+json",
        json: {
          code: "session_unavailable",
          detail: "Target workspace unavailable.",
          status: 503,
          title: "Session unavailable",
          type: "https://kinship.test/problems/session_unavailable",
        },
        status: 503,
      });
    });
    await answering(page, "accept", () => switchTo(otherWorkspaceId));
    await expect(page.locator("#app-toasts > li")).toHaveCount(1);
    await expect(name).toHaveValue("Draft");
    await page.unroute("**/api/v1/session");
    await answering(page, "accept", () => switchTo(otherWorkspaceId));
    await expect(name).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add a tag" })).toBeVisible();
    await expect(rows(page, "Tags")).toHaveCount(0);
    await switchTo(workspaceId);
    await expect(rows(page, "Tags")).toHaveText([/Close friends/]);

    await openList(page, "reminder-rules");
    const days = page.getByLabel("Days before", { exact: true });
    await page.getByRole("button", { name: "Add a reminder" }).click();
    await days.fill("14");
    await days.press("Enter");
    await choose(page, "14 days before", "Edit");
    await days.fill("3");
    await days.press("Enter");
    await expect(rows(page, "Reminders").filter({ hasText: "3 days before" }))
      .toBeVisible();

    // Dragged by its grip, an entry stays where it was dropped.
    await openList(page, "activity-types");
    const activities = rows(page, "Activities");
    await expect(activities.first()).toContainText("Meal");
    const handle = await activities.first().locator(".list-grip")
      .boundingBox();
    const target = await activities.nth(2).boundingBox();
    const x = handle!.x + handle!.width / 2;
    await page.mouse.move(x, handle!.y + handle!.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, target!.y + target!.height * .75, { steps: 8 });
    await page.mouse.up();
    await expect(activities.nth(2)).toContainText("Meal");
    await expect.poll(async () => {
      const answer = await page.request.get(
        `${origin}/api/v1/settings/personalization/activity-types`,
        { headers: { "X-Workspace-Id": workspaceId } },
      );
      const { entries } = await answer.json() as {
        entries: readonly { readonly name: string }[];
      };
      return entries.findIndex((entry) => entry.name === "Meal");
    }).toBe(2);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBe(true);
    await expectAccessible(page);

    // The same for everyone, so there is nothing to press.
    await openList(page, "pet-categories");
    await expect(rows(page, "Pets").filter({ hasText: "dog" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);

    const memberEmail = `personalization-member-${suffix}@example.test`;
    await registerVerified(request, {
      email: memberEmail,
      firstName: "Workspace",
      lastName: "Member",
      workspaceName: "Member circle",
    }, bareToken);
    databaseSql(
      `insert into crm.workspace_members (workspace_id, user_id, role, status) select ${
        sqlLiteral(workspaceId)
      }::uuid, id, 'member', 'active' from crm.users where email = ${
        sqlLiteral(memberEmail)
      }`,
    );
    const memberContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const memberPage = await memberContext.newPage();
    await submitSignIn(memberPage, memberEmail);
    await memberPage.evaluate(
      (id) => sessionStorage.setItem("kinship.active-workspace", id),
      workspaceId,
    );
    await memberPage.goto("/app/settings");
    const settings = memberPage.getByRole("main");
    await expect(settings.getByRole("link", { name: /^Profile/ }).first())
      .toBeVisible();
    await expect(settings.getByRole("link", { name: /^Lists and labels/ }))
      .toHaveCount(0);
    await openList(memberPage, "tags");
    await expect(
      memberPage.getByRole("heading", { name: "You can’t open this page" }),
    ).toBeVisible();
    await memberContext.close();
  },
);

test(
  "[WORKSPACE-003] a person keeps a tag that takes another's place, and what a hidden section holds",
  { annotation: { type: "flow", description: "WORKSPACE-003" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    await signInOwner(
      page,
      request,
      `person-sections-${browserName}-${Date.now()}@example.test`,
    );
    for (const name of ["Close friends", "Trusted people"]) {
      const made = await page.request.post(
        `${origin}/api/v1/settings/personalization/tags`,
        { data: { name }, headers: { origin } },
      );
      expect(made.ok()).toBe(true);
    }
    const profilePath = await saveNewPerson(page, "Ada", "Lovelace");
    await settlePersonWorkspace(page);
    const personTags = page.getByRole("region", { name: "Tags" });
    const adding = await addPersonDetail(page, "Tags");
    await adding.getByRole("button", { name: "Tag", exact: true }).click();
    await page.getByRole("option", { name: "Close friends" }).click();
    await page.keyboard.press("Escape");
    await saveDialog(adding);
    await expect(personTags).toContainText("Close friends");
    await settlePersonWorkspace(page);

    await openList(page, "tags");
    await expect(rows(page, "Tags").filter({ hasText: "Close friends" }))
      .toContainText("1 person");
    await choose(page, "Close friends", "Delete");
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("What they get instead").selectOption({
      label: "Trusted people",
    });
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(rows(page, "Tags")).toHaveText([/Trusted people/]);
    await page.goto(profilePath);
    await expect(personTags).toContainText("Trusted people");
    await settlePersonWorkspace(page);

    await openList(page, "profile-modules");
    const tags = page.getByRole("checkbox", { name: "Tags" });
    /** Ticks or unticks the section and waits until the server knows. */
    const showTags = async (show: boolean) => {
      const saved = page.waitForResponse((response) =>
        response.url().includes("/personalization/profile-modules/") &&
        response.request().method() === "PATCH"
      );
      await tags.setChecked(show);
      expect((await saved).status()).toBe(200);
    };
    await showTags(false);
    await page.goto(profilePath);
    await settlePersonWorkspace(page);
    await expect(personTags).not.toContainText("Trusted people");
    await page.getByRole("button", { name: "Add a detail" }).click();
    await expect(page.getByRole("menuitem", { name: "Work" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Tags" })).toHaveCount(0);

    await openList(page, "profile-modules");
    await showTags(true);
    await page.goto(profilePath);
    await expect(personTags).toContainText("Trusted people");
  },
);
