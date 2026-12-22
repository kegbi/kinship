import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { origin } from "./support/env.ts";
import { activateGlobalSearch } from "./support/islands.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { openPerson } from "./support/profile.ts";
import { answering } from "./support/questions.ts";
import { openAdd, openMemberPopover } from "./support/shell.ts";
import { signIn } from "./support/sign-in.ts";

async function registerAccount(
  request: APIRequestContext,
  email: string,
  workspaceName: string,
): Promise<void> {
  await registerVerified(request, {
    email,
    firstName: "Test",
    lastName: "Member",
    workspaceName,
  });
}

/** The workspace `email` registered. */
function workspaceOf(email: string): string {
  return databaseValue(
    `select w.id::text from crm.workspaces w join crm.users u on u.id = w.created_by_user_id where u.email = ${
      sqlLiteral(email)
    }`,
  );
}

/** Makes `email` a member of another workspace as well. */
function join(
  workspaceId: string,
  email: string,
  role: "admin" | "member" = "member",
): void {
  databaseSql(
    `with inserted as (insert into crm.workspace_members (id, workspace_id, user_id, role, status, joined_at, created_at, updated_at) select gen_random_uuid(), ${
      sqlLiteral(workspaceId)
    }::uuid, id, '${role}', 'active', now(), now(), now() from crm.users where email = ${
      sqlLiteral(email)
    } returning id, workspace_id) insert into crm.member_preferences (member_id, workspace_id) select id, workspace_id from inserted`,
  );
}

function membershipOf(email: string, workspaceId: string): string {
  return databaseValue(
    `select wm.id::text from crm.workspace_members wm join crm.users u on u.id = wm.user_id where u.email = ${
      sqlLiteral(email)
    } and wm.workspace_id = ${sqlLiteral(workspaceId)}::uuid`,
  );
}

/** Opens `path` in one of the member's workspaces. */
async function openIn(
  page: Page,
  workspaceId: string,
  path: string,
): Promise<void> {
  await page.evaluate(
    (id) => sessionStorage.setItem("kinship.active-workspace", id),
    workspaceId,
  );
  await page.goto(path);
}

/** Saves the open form of settings and waits until it says so. */
async function save(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ }))
    .toBeVisible();
}

test(
  "[AUTH-004] APR-010 fluid layout follows saved membership preferences across desktop, mobile, and navigation",
  { annotation: [{ type: "flow", description: "AUTH-004" }] },
  async ({ page, request, browserName }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    const suffix = `${browserName}-${Date.now()}`;
    const email = `layout-${suffix}@example.test`;
    const otherEmail = `layout-other-${suffix}@example.test`;
    await registerAccount(request, email, `Layout ${suffix}`);
    await registerAccount(request, otherEmail, `Other layout ${suffix}`);
    const workspaceId = workspaceOf(email);
    const otherWorkspaceId = workspaceOf(otherEmail);
    join(otherWorkspaceId, email);
    await signIn(page, email);
    const created = await page.request.post(`${origin}/api/v1/people`, {
      headers: { "X-Workspace-Id": workspaceId, Origin: origin },
      data: { givenName: "Layout", familyName: "Person", isPartial: false },
    });
    expect(created.status()).toBe(201);
    const personId = (await created.json()).person.id;
    const width = (selector: string) =>
      page.locator(selector).evaluate((element) =>
        element.getBoundingClientRect().width
      );
    // Polled: a workspace switch or a resize lays the page out again after
    // the attribute that announces it has changed.
    const noOverflow = () =>
      expect.poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
      ).toBe(true);

    await page.goto("/app/settings/preferences");
    const pageWidth = page.getByRole("group", { name: "Page width" });
    const normal = pageWidth.getByRole("radio", { name: "Normal" });
    const full = pageWidth.getByRole("radio", { name: "Full" });
    await expect(normal).toBeChecked();
    await expect.poll(() => width("main.page")).toBe(1224);
    await pageWidth.getByText("Full").click();
    expect(await width("main.page")).toBe(1224);
    await save(page);
    await expect.poll(() => width("main.page")).toBe(1920);
    await noOverflow();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => width("main.page")).toBe(390);
    await noOverflow();

    // The other workspace has a width of its own.
    await openMemberPopover(page);
    await page.getByLabel("Switch workspace").selectOption(otherWorkspaceId);
    await expect(normal).toBeChecked();
    await expect(page.locator("#protected-shell")).toHaveAttribute(
      "data-fluid-layout",
      "false",
    );
    await noOverflow();
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect.poll(() => width("main.page")).toBe(1224);
    await openMemberPopover(page);
    await page.getByLabel("Switch workspace").selectOption(workspaceId);
    await expect(full).toBeChecked();
    await expect.poll(() => width("main.page")).toBe(1920);

    await page.getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "People", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/people$/);
    await expect.poll(() => width("main.page")).toBe(1920);
    await openPerson(page, personId);
    await expect.poll(() => width("main.page")).toBe(1920);
    await noOverflow();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => width("main.page")).toBe(390);
    await noOverflow();

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/app/settings/preferences");
    await pageWidth.getByText("Normal").click();
    await save(page);
    await expect.poll(() => width("main.page")).toBe(1224);
    await openPerson(page, personId);
    await expect.poll(() => width("main.page")).toBe(1224);
    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow();
    await page.goto("/app");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("#protected-shell")).toHaveAttribute(
      "data-fluid-layout",
      "false",
    );
    await noOverflow();
  },
);

test(
  "[AUTH-004] APR-009 saved locale and effective timezone agree across profile, timeline, reminders, and audit",
  {
    annotation: [{ type: "flow", description: "AUTH-004" }],
  },
  async ({ page, request, browserName }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const email = `time-presentation-${browserName}-${Date.now()}@example.test`;
    await registerAccount(request, email, "Time presentation circle");
    await signIn(page, email);
    const session = await (await page.request.get(`${origin}/api/v1/session`))
      .json();
    const workspaceId = session.workspace.id;
    const memberId = session.member.id;
    const created = await page.request.post(`${origin}/api/v1/people`, {
      headers: { "X-Workspace-Id": workspaceId, Origin: origin },
      data: { givenName: "Time", familyName: "Person", isPartial: false },
    });
    expect(created.status()).toBe(201);
    const personId = (await created.json()).person.id;
    const instant = "2026-09-04T22:10:00Z";
    const noteId = crypto.randomUUID();
    const reminderId = crypto.randomUUID();
    const calendarId = crypto.randomUUID();
    const partialId = crypto.randomUUID();
    databaseSql(
      `update crm.workspace_settings set default_timezone = 'Europe/Belgrade' where workspace_id = ${
        sqlLiteral(workspaceId)
      }::uuid;
    insert into crm.calls (workspace_id, person_id, called_at, content) values (${
        sqlLiteral(workspaceId)
      }::uuid, ${sqlLiteral(personId)}::uuid, '${instant}', 'APR-009 contact');
    insert into crm.notes (id, workspace_id, person_id, body, created_by_member_id, created_at) values (${
        sqlLiteral(noteId)
      }::uuid, ${sqlLiteral(workspaceId)}::uuid, ${
        sqlLiteral(personId)
      }::uuid, 'APR-009 midnight note', ${
        sqlLiteral(memberId)
      }::uuid, '${instant}');
    insert into crm.life_events (id, workspace_id, person_id, name, year, month, day, precision) values
      (${sqlLiteral(calendarId)}::uuid, ${sqlLiteral(workspaceId)}::uuid, ${
        sqlLiteral(personId)
      }::uuid, 'APR-009 calendar date', 2026, 9, 5, 'full'),
      (${sqlLiteral(partialId)}::uuid, ${sqlLiteral(workspaceId)}::uuid, ${
        sqlLiteral(personId)
      }::uuid, 'APR-009 year unknown', null, 2, 29, 'month_day');
    insert into crm.reminders (id, workspace_id, person_id, title, anchor_on, created_by_member_id) values (${
        sqlLiteral(reminderId)
      }::uuid, ${sqlLiteral(workspaceId)}::uuid, ${
        sqlLiteral(personId)
      }::uuid, 'APR-009 reminder', '2099-09-05', ${sqlLiteral(memberId)}::uuid);
    insert into crm.reminder_occurrences (reminder_id, member_id, occurs_on, deliver_at, status, workspace_id) values (${
        sqlLiteral(reminderId)
      }::uuid, ${
        sqlLiteral(memberId)
      }::uuid, '2099-09-05', '2099-09-05T10:00:00Z', 'pending', (select scope.workspace_id from crm.reminders scope where scope.id = ${
        sqlLiteral(reminderId)
      }::uuid));
    insert into crm.audit_events (workspace_id, actor_member_id, actor_name_snapshot, person_id, subject_type, subject_id, action, payload, occurred_at) values
      (${sqlLiteral(workspaceId)}::uuid, ${
        sqlLiteral(memberId)
      }::uuid, 'Test Member', ${sqlLiteral(personId)}::uuid, 'note', ${
        sqlLiteral(noteId)
      }::uuid, 'interactions.interaction-or-note-created', '{"kind":"note"}', '${instant}');`,
    );
    const setPreferences = async (locale: string, timezone: string) => {
      await page.goto("/app/settings/preferences");
      await page.getByLabel("Language", { exact: true }).selectOption(locale);
      const zone = page.getByRole("combobox", { name: "Time zone" });
      await zone.fill(timezone);
      if (timezone) {
        await page.getByRole("option", { name: timezone, exact: true }).click();
      } else {
        await zone.press("Tab");
      }
      await expect(zone).toHaveValue(timezone);
      await save(page);
    };
    /**
     * An instant moves with the time zone, a day in the calendar does not, and
     * a reminder stays at noon of its own day.
     */
    const checkTimes = async (
      says: {
        readonly calendar: string;
        readonly instant: RegExp;
        readonly instantDay: string;
        readonly reminder: RegExp;
        readonly yearless: string;
      },
    ) => {
      await openPerson(page, personId);
      await expect(page.locator("#person-head .mark"))
        .toHaveAttribute("title", says.instant);
      await expect(
        page.getByRole("region", { name: "Coming up" }).getByRole("listitem")
          .filter({ hasText: "APR-009 reminder" }).locator("time"),
      ).toHaveAttribute("title", says.reminder);
      const day = (words: string) =>
        page.getByRole("region", { name: "History" }).getByRole("listitem")
          .filter({ hasText: words }).locator(".entry-day");
      await expect(day("APR-009 midnight note")).toHaveText(says.instantDay);
      await expect(day("APR-009 midnight note"))
        .toHaveAttribute("title", says.instant);
      await expect(day("APR-009 calendar date")).toHaveText(says.calendar);
      await expect(day("APR-009 year unknown")).toHaveText(says.yearless);
      await page.goto(`/app/people/${personId}/audit`);
      await expect(
        page.locator("#history-events li").filter({ hasText: "wrote a note" })
          .locator("time"),
      ).toHaveAttribute("title", says.instant);
    };
    await setPreferences("de", "");
    const inherited =
      await (await page.request.get(`${origin}/api/v1/settings/preferences`))
        .json();
    expect(inherited.preferences.effectiveTimezone).toBe("Europe/Belgrade");
    expect(inherited.preferences.timezone).toBeUndefined();
    await checkTimes({
      calendar: "5. Sept.",
      instant: /^Samstag, 5\. September 2026\b.*\b00:10$/u,
      instantDay: "5. Sept.",
      reminder: /^Samstag, 5\. September 2099\b.*\b12:00$/u,
      yearless: "29. Feb.",
    });
    await setPreferences("en-US", "America/Los_Angeles");
    await checkTimes({
      calendar: "Sep 5",
      instant: /^Friday, September 4, 2026\b.*\b3:10\sPM$/u,
      instantDay: "Sep 4",
      reminder: /^Saturday, September 5, 2099\b.*\b12:00\sPM$/u,
      yearless: "Feb 29",
    });
  },
);

test(
  "[AUTH-004] APR-008 saved name and sort preferences follow the active membership",
  {
    annotation: [
      { type: "flow", description: "AUTH-004" },
    ],
  },
  async ({ page, request, browserName }) => {
    test.setTimeout(240_000);
    page.setDefaultTimeout(15_000);
    const suffix = `${browserName}-${Date.now()}`;
    const email = `names-${suffix}@example.test`;
    const otherEmail = `names-other-${suffix}@example.test`;
    await registerAccount(request, email, `Names ${suffix}`);
    await registerAccount(request, otherEmail, `Other names ${suffix}`);
    const workspaceId = workspaceOf(email);
    const otherWorkspaceId = workspaceOf(otherEmail);
    join(otherWorkspaceId, email);
    await signIn(page, email);
    const createPerson = async (
      targetWorkspaceId: string,
      identity: {
        givenName: string;
        familyName?: string;
        nickname?: string;
        isPartial?: boolean;
      },
    ) => {
      const created = await page.request.post(`${origin}/api/v1/people`, {
        headers: { "X-Workspace-Id": targetWorkspaceId, Origin: origin },
        data: { ...identity, isPartial: identity.isPartial ?? false },
      });
      expect(created.status()).toBe(201);
      return (await created.json() as { person: { id: string } }).person.id;
    };
    const adaId = await createPerson(workspaceId, {
      givenName: "Ada",
      familyName: "Zulu",
    });
    await createPerson(workspaceId, { givenName: "Zoe", familyName: "Alpha" });
    const partialId = await createPerson(workspaceId, {
      givenName: "",
      nickname: "Sunny",
      isPartial: true,
    });
    await createPerson(otherWorkspaceId, {
      givenName: "Ada",
      familyName: "Zulu",
    });
    await createPerson(otherWorkspaceId, {
      givenName: "Zoe",
      familyName: "Alpha",
    });

    await page.goto("/app/settings/preferences");
    await page.getByLabel("Show names as").selectOption(
      "family_given_nickname",
    );
    await page.getByLabel("Sort people by").selectOption("family_name_asc");
    await save(page);
    const order = page.getByRole("button", { name: /^Sort by/u });
    const names = page.getByRole("table").getByRole("cell").getByRole("link");
    await page.goto("/app/people");
    await expect(order).toHaveText("Sort by last name");
    await expect(names).toHaveText(["Alpha Zoe", "Sunny", "Zulu Ada"]);
    // What the address asks for wins, also after a reload.
    await page.goto("/app/people?sort=given-name");
    await expect(order).toHaveText("Sort by first name");
    await expect(names).toHaveText(["Zulu Ada", "Sunny", "Alpha Zoe"]);
    await page.reload();
    await expect(order).toHaveText("Sort by first name");

    const recordedView = page.waitForResponse((response) =>
      response.url().endsWith(`/api/v1/people/${adaId}/view`) &&
      response.request().method() === "POST" && response.status() === 200
    );
    const heading = page.getByRole("heading", { level: 1 });
    await openPerson(page, adaId);
    await expect(heading).toHaveText("Zulu Ada");
    await recordedView;
    // The palette mounts on intent (FER-01); ArrowDown then opens it.
    await activateGlobalSearch(page);
    const search = page.getByRole("combobox", { name: "Search" });
    const found = page.getByRole("dialog", { name: "Search" })
      .getByRole("option").filter({ hasText: "Zulu Ada" });
    await search.press("ArrowDown");
    await expect(found).toBeVisible();
    await search.fill("Ada");
    await expect(found).toBeVisible();
    await page.getByRole("button", { name: "Close search" }).click();
    await page.goto("/app");
    await openAdd(page, "Log contact");
    await page.getByRole("button", { name: "Choose who" }).click();
    for (const name of ["Zulu Ada", "Sunny"]) {
      await expect(page.getByRole("option", { name })).toBeVisible();
    }
    await openPerson(page, partialId);
    await expect(heading).toHaveText("Sunny");
    await expect(page.getByText("Full name not known")).toBeVisible();

    await page.goto("/app/people");
    await openMemberPopover(page);
    await page.getByLabel("Switch workspace").selectOption(otherWorkspaceId);
    await expect(order).toHaveText("Sort by first name");
    await expect(names).toHaveText(["Ada Zulu", "Zoe Alpha"]);
    await openMemberPopover(page);
    await page.getByLabel("Switch workspace").selectOption(workspaceId);
    await expect(order).toHaveText("Sort by last name");
    await expect(names).toHaveText(["Alpha Zoe", "Sunny", "Zulu Ada"]);
  },
);

test(
  "[AUTH-004] a member changes their own profile, preferences, and sessions",
  { annotation: { type: "flow", description: "AUTH-004" } },
  async ({ browser, browserName, page, request }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const email = `settings-${browserName}-${Date.now()}@example.test`;
    await registerAccount(request, email, "Settings circle");
    await signIn(page, email);
    const saving = page.getByRole("button", { name: "Save", exact: true });

    // The overview finds a setting and opens its page at it.
    await page.goto("/app/settings");
    await page.getByRole("searchbox", { name: "Find a setting" }).fill(
      "first name",
    );
    await page.getByRole("list", { name: "Settings found" })
      .getByRole("link", { name: "Name Profile" }).click();
    const firstName = page.getByLabel("First name");
    await expect(firstName).toBeFocused();
    await firstName.fill("");
    await saving.click();
    await expect(firstName).toHaveAttribute("aria-invalid", "true");
    await expect(firstName).toBeFocused();
    await expectAccessible(page);
    await firstName.fill("Ada");
    const question = await answering(
      page,
      "dismiss",
      () => page.getByRole("link", { name: "Settings", exact: true }).click(),
    );
    expect(question.type()).toBe("beforeunload");
    await expect(firstName).toHaveValue("Ada");
    await save(page);

    await page.goto("/app/settings/preferences");
    const language = page.getByLabel("Language", { exact: true });
    const timeZone = page.getByRole("combobox", { name: "Time zone" });
    const currency = page.getByLabel("Currency");
    await language.selectOption("sr-Latn");
    await currency.selectOption("EUR");
    // Only the server knows every time zone.
    await timeZone.fill("Not/AZone");
    await timeZone.press("Tab");
    await saving.click();
    await expect(timeZone).toHaveAttribute("aria-invalid", "true");
    await expect(timeZone).toBeFocused();
    await timeZone.fill("Belgrade");
    await page.getByRole("option", { name: "Europe/Belgrade" }).click();
    await save(page);
    await page.reload();
    await expect(timeZone).toHaveValue("Europe/Belgrade");
    await expect(language).toHaveValue("sr-Latn");
    await expect(currency).toHaveValue("EUR");

    // A theme is kept as soon as it is chosen: nothing is left to save.
    const html = page.locator("html");
    const theme = page.getByRole("main").getByRole("group", { name: "Theme" });
    const kept = page.waitForResponse((response) =>
      response.url().endsWith("/api/v1/member/ui-state") &&
      response.request().method() === "PATCH"
    );
    await theme.getByText("Dark").click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    expect((await kept).status()).toBe(200);
    expect(
      await page.evaluate(() =>
        globalThis.dispatchEvent(
          new Event("beforeunload", { cancelable: true }),
        )
      ),
    ).toBe(true);
    await expectAccessible(page);
    await page.evaluate(() => localStorage.removeItem("kinship.theme"));
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(theme.getByRole("radio", { name: "Dark" })).toBeChecked();
    // The member menu chooses the same one, and a page without a session
    // still has it.
    await openMemberPopover(page);
    await page.locator("#member-menu").getByText("Light").click();
    await expect(theme.getByRole("radio", { name: "Light" })).toBeChecked();
    await page.goto("/auth/sign-in");
    await expect(html).toHaveAttribute("data-theme", "light");

    const elsewhere = await browser.newContext({ ignoreHTTPSErrors: true });
    const otherPage = await elsewhere.newPage();
    await signIn(otherPage, email);
    await page.goto("/app/settings/security");
    const sessions = page.getByRole("list", { name: "Where you are signed in" })
      .getByRole("listitem");
    await expect(sessions).toHaveCount(2);
    await sessions.filter({ hasNotText: "This one" }).getByRole("button")
      .click();
    await expect(sessions).toHaveCount(1);
    await otherPage.goto("/app");
    await expect(
      otherPage.getByRole("heading", { name: "Sign in to continue" }),
    ).toBeVisible();
    await elsewhere.close();
    await sessions.getByRole("button").click();
    await expect(page).toHaveURL(/\/auth\/sign-in$/);
  },
);

test(
  "[WORKSPACE-001] an administrator changes this workspace and its members, and no other",
  { annotation: { type: "flow", description: "WORKSPACE-001" } },
  async ({ browser, browserName, page, request }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const suffix = `${browserName}-${Date.now()}`;
    const ownerEmail = `settings-owner-${suffix}@example.test`;
    const memberEmail = `settings-member-${suffix}@example.test`;
    const foreignEmail = `settings-foreign-${suffix}@example.test`;
    await registerAccount(request, ownerEmail, `Owner ${suffix}`);
    await registerAccount(request, memberEmail, `Member ${suffix}`);
    await registerAccount(request, foreignEmail, `Foreign ${suffix}`);
    const workspaceId = workspaceOf(ownerEmail);
    const foreignWorkspaceId = workspaceOf(foreignEmail);
    join(workspaceId, memberEmail);
    join(foreignWorkspaceId, ownerEmail, "admin");

    await signIn(page, ownerEmail);
    await openIn(page, workspaceId, "/app/settings/workspace");
    const name = page.getByLabel("Name", { exact: true });
    const switcher = page.getByLabel("Switch workspace");
    await expect(name).toHaveValue(`Owner ${suffix}`);
    await name.fill(`Unsaved ${suffix}`);
    await openMemberPopover(page);
    const question = await answering(
      page,
      "dismiss",
      () => switcher.selectOption(foreignWorkspaceId),
    );
    expect(question.type()).toBe("confirm");
    await expect(switcher).toHaveValue(workspaceId);
    await expect(name).toHaveValue(`Unsaved ${suffix}`);
    await openMemberPopover(page);
    await answering(
      page,
      "accept",
      () => switcher.selectOption(foreignWorkspaceId),
    );
    await expect(name).toHaveValue(`Foreign ${suffix}`);
    await openMemberPopover(page);
    await switcher.selectOption(workspaceId);
    await expect(name).toHaveValue(`Owner ${suffix}`);

    const timeZone = page.getByRole("combobox", { name: "Time zone" });
    const reminderTime = page.getByLabel("Reminder time");
    await name.fill(`Trusted ${suffix}`);
    await page.getByLabel("Short name").fill(`trusted-${suffix}`);
    await page.getByLabel("Language", { exact: true }).selectOption("sr-Latn");
    await timeZone.fill("Belgrade");
    await page.getByRole("option", { name: "Europe/Belgrade" }).click();
    await page.getByLabel("Currency").selectOption("EUR");
    await reminderTime.fill("09:30");
    await save(page);
    await page.reload();
    await expect(name).toHaveValue(`Trusted ${suffix}`);
    await expect(timeZone).toHaveValue("Europe/Belgrade");
    await expect(reminderTime).toHaveValue("09:30");

    await page.goto("/app/settings/members");
    const members = page.getByRole("list", { name: "Members" })
      .getByRole("listitem");
    const member = members.filter({ hasText: memberEmail });
    const make = async (role: string) => {
      await member.getByRole("button").click();
      await page.getByRole("menuitem", { name: `Make them ${role}` }).click();
    };
    await make("an admin");
    await expect(member).toContainText("Admin");
    await make("a member");
    await expect(member).toContainText("Member");
    // The last owner stays one: the page offers nothing else, and the server
    // refuses it. Someone of another workspace is not there at all.
    await expect(members.filter({ hasText: ownerEmail }).getByRole("button"))
      .toHaveCount(0);
    const change = async (memberId: string) =>
      (await page.request.patch(
        `${origin}/api/v1/settings/members/${memberId}`,
        {
          data: { role: "member", status: "active" },
          headers: { origin, "X-Workspace-Id": workspaceId },
        },
      )).status();
    expect(await change(membershipOf(ownerEmail, workspaceId))).toBe(409);
    expect(await change(membershipOf(foreignEmail, foreignWorkspaceId)))
      .toBe(404);

    const memberContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const memberPage = await memberContext.newPage();
    await signIn(memberPage, memberEmail);
    await openIn(memberPage, workspaceId, "/app/settings/workspace");
    await expect(
      memberPage.getByRole("heading", { name: "You can’t open this page" }),
    ).toBeVisible();
    await memberContext.close();
  },
);
