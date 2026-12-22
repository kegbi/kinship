import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { randomUUID } from "node:crypto";
import { registerVerified } from "./support/api.ts";
import { databaseSql, sqlLiteral } from "./support/database.ts";
import { origin, sessionCookieName } from "./support/env.ts";
import { settleNavigation } from "./support/navigation.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  keyboardOpenMemberMenu,
  memberMenuToggle,
  openMemberPopover,
} from "./support/shell.ts";
import { signIn } from "./support/sign-in.ts";

/** Makes a second workspace the member belongs to, and answers its id. */
function joinWorkspace(email: string, name: string): string {
  const workspaceId = randomUUID();
  databaseSql(`
    insert into crm.workspaces (id, name, status, created_by_user_id)
    select '${workspaceId}'::uuid, ${sqlLiteral(name)}, 'active', id
      from crm.users where email = ${sqlLiteral(email)};
    insert into crm.workspace_members (workspace_id, user_id, role, status, joined_at)
    select '${workspaceId}'::uuid, id, 'member', 'active', now()
      from crm.users where email = ${sqlLiteral(email)};
  `);
  return workspaceId;
}

const navigation = (page: Page) =>
  page.getByRole("navigation", { name: "Main", exact: true });
const switcher = (page: Page) => page.getByLabel("Switch workspace");
const messages = (page: Page) => page.getByRole("list", { name: "Messages" });
const signInLink = (page: Page) =>
  page.locator("#access-state").getByRole("link", { name: "Sign in" });

/** Whether a finger can hit it where it stands. */
async function expectTouchable(control: Locator): Promise<void> {
  await expect(control).toBeInViewport({ ratio: 1 });
  const box = (await control.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
}

/** Tabs once and expects `control` to take the focus, visibly. */
async function expectNextStop(page: Page, control: Locator): Promise<void> {
  await page.keyboard.press("Tab");
  await expect(control).toBeFocused();
  await expect(control).toBeInViewport();
}

test(
  "[APP-002C] [APR-007] keeps every way around within reach on a phone, by touch and by keyboard",
  { annotation: { type: "leaf", description: "APP-002C" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const email = `apr-007-${browserName}-${Date.now()}@example.test`;
    const workspaceName =
      "Family, friends and community across many places and generations";
    await registerVerified(request, {
      email,
      firstName: "Ada",
      lastName: "Lovelace",
      workspaceName,
    });
    joinWorkspace(email, `${workspaceName} overseas`);
    await signIn(page, email);

    const search = page.getByRole("button", { name: "Search", exact: true });
    const add = page.getByRole("button", { name: "Add", exact: true });
    const bell = page.getByRole("button", { name: /^Notifications/ });
    const toggle = memberMenuToggle(page);
    const pages = [
      ["Today", "/app"],
      ["People", "/app/people"],
      ["Tasks", "/app/tasks"],
      ["Journal", "/app/journal"],
    ] as const;

    // On the narrowest phone nothing hangs over the edge, and every page
    // leads to every other.
    await page.setViewportSize({ width: 320, height: 568 });
    for (const [name, path] of pages) {
      await navigation(page).getByRole("link", { name, exact: true })
        .press("Enter");
      await expect(page).toHaveURL(`${origin}${path}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
      for (const [label] of pages) {
        await expectTouchable(
          navigation(page).getByRole("link", { name: label, exact: true }),
        );
      }
      for (const control of [search, add, bell, toggle]) {
        await expectTouchable(control);
      }
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(320);
    }

    // The keyboard passes the same things, each in sight when it has the
    // focus, and every dialog gives the focus back.
    await page.goto("/app/tasks");
    await expect(bell).toBeEnabled();
    for (
      const control of [
        page.getByRole("link", { name: "Skip to main content" }),
        page.getByRole("link", { name: "Kinship", exact: true }),
        ...pages.map(([name]) =>
          navigation(page).getByRole("link", { name, exact: true })
        ),
        search,
      ]
    ) await expectNextStop(page, control);
    await page.keyboard.press("Enter");
    const palette = page.getByRole("dialog", { name: "Search" });
    await expect(palette).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    await expect(search).toBeFocused();

    await expectNextStop(page, add);
    await page.keyboard.press("Enter");
    const menu = page.locator("#add-menu");
    await expectNextStop(
      page,
      menu.getByRole("button", { name: "Log contact" }),
    );
    await expectNextStop(page, menu.getByRole("link", { name: "Person" }));
    await expect(menu.getByRole("link", { name: "Person" }))
      .toHaveAttribute("href", "/app/people/new");
    await expectNextStop(page, menu.getByRole("button", { name: "Task" }));
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "New task" });
    await expect(dialog).toBeVisible();
    await expect(menu).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(add).toBeFocused();

    await expectNextStop(page, bell);
    await expectNextStop(page, toggle);
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expectAccessible(page, { networkIdle: true });
    for (
      const control of [
        switcher(page),
        page.getByRole("link", { name: "Your profile" }),
        page.getByRole("link", { name: "Settings", exact: true }),
      ]
    ) await expectNextStop(page, control);
    const theme = page.getByRole("group", { name: "Theme" });
    await page.keyboard.press("Tab");
    await expect(theme.getByRole("radio", { checked: true })).toBeFocused();
    await expect(theme).toBeInViewport();
    await expectNextStop(page, page.getByRole("button", { name: "Sign out" }));
    // Moving on closes the menu, and so does a press beside it.
    await page.keyboard.press("Tab");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(switcher(page)).toBeInViewport({ ratio: 1 });
    const { height, x, y } =
      (await page.locator("#member-menu").boundingBox())!;
    await page.mouse.click(x, y + height + 20);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  },
);

test(
  "[APP-002C] opens a signed-in page only for a member of the workspace it shows",
  {
    annotation: [
      { type: "flow", description: "TODAY-001" },
      { type: "flow", description: "AUTH-003" },
      { type: "leaf", description: "APP-002C" },
    ],
  },
  async ({ browser, browserName, context, page, request }) => {
    test.setTimeout(120_000);
    const email = `app-002c-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Ada",
      lastName: "Lovelace",
      workspaceName: "Analytical circle",
    });
    await signIn(page, email);
    await expect(page.locator("body"))
      .toHaveAttribute("data-page-id", "app.today");
    // Nothing about the member stays behind in the browser.
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
    await openMemberPopover(page);
    await expect(switcher(page)).toBeHidden();

    const second = joinWorkspace(email, "Community circle");
    await page.goto("/app");
    await openMemberPopover(page);
    const first = await switcher(page).inputValue();
    expect(first).not.toBe(second);
    await switcher(page).selectOption(second);
    await expect(switcher(page)).toBeHidden();
    await expect(page.locator("#protected-shell")).toBeVisible();
    await openMemberPopover(page);
    await expect(switcher(page)).toHaveValue(second);

    // A workspace that does not open leaves the member where they are, and
    // so does signing out while the server is out of reach.
    await page.route(
      "**/api/v1/session",
      (route) =>
        route.request().headers()["x-workspace-id"] === first
          ? route.abort("failed")
          : route.continue(),
    );
    await switcher(page).focus();
    await switcher(page).selectOption(first);
    await expect(messages(page).getByRole("listitem")).toHaveCount(1);
    await expect(switcher(page)).toHaveValue(second);
    await expect(switcher(page)).toBeFocused();
    await page.unroute("**/api/v1/session");
    await page.route("**/api/v1/sign-out", (route) => route.abort("failed"));
    const signOut = page.getByRole("button", { name: "Sign out" });
    await signOut.click();
    await expect(messages(page).getByRole("listitem")).toHaveCount(2);
    await expect(page).toHaveURL(/\/app$/);
    await page.unroute("**/api/v1/sign-out");

    // The session opens no workspace it has no part in, and no other site
    // can end it.
    const foreign = randomUUID();
    databaseSql(`
      insert into crm.workspaces (id, name, status, created_by_user_id)
      select '${foreign}'::uuid, 'Foreign circle', 'active', id
        from crm.users where email = ${sqlLiteral(email)};
    `);
    const { value } = (await context.cookies())
      .find(({ name }) => name === sessionCookieName)!;
    const cookie = `${sessionCookieName}=${value}`;
    expect((await request.get(`${origin}/api/v1/session`, {
      headers: { cookie, "X-Workspace-Id": foreign },
    })).status()).toBe(401);
    expect((await request.post(`${origin}/api/v1/sign-out`, {
      headers: { cookie, origin: "https://attacker.invalid" },
    })).status()).toBe(403);
    await page.reload();
    await expect(page.locator("#protected-shell")).toBeVisible();

    // A membership that is paused takes its workspace away, the last one
    // the way in.
    const setMembership = (status: "active" | "suspended", workspace = "") =>
      databaseSql(`
        update crm.workspace_members set status = '${status}'
        where user_id = (select id from crm.users where email = ${
        sqlLiteral(email)
      })${workspace && ` and workspace_id = '${workspace}'::uuid`};
      `);
    setMembership("suspended", second);
    await page.reload();
    await openMemberPopover(page);
    await expect(switcher(page)).toBeHidden();
    await expect(page.locator("#member-menu")).toContainText(
      "Analytical circle",
    );
    setMembership("suspended");
    await page.reload();
    await expect(signInLink(page)).toBeVisible();
    await expect(page.locator("#protected-shell")).toBeHidden();

    setMembership("active", first);
    await signIn(page, email);
    await keyboardOpenMemberMenu(page);
    await signOut.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/auth\/sign-in$/);
    await settleNavigation(page);
    await page.goto("/app");
    await expect(signInLink(page)).toBeVisible();

    const anonymous = await browser.newContext({
      baseURL: origin,
      ignoreHTTPSErrors: true,
    });
    try {
      const stranger = await anonymous.newPage();
      await stranger.goto("/app");
      await expect(signInLink(stranger)).toBeVisible();
    } finally {
      await anonymous.close();
    }
  },
);
