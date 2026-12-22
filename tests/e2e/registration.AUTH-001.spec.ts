import type { Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { register } from "./support/api.ts";
import { databaseValue, sqlLiteral } from "./support/database.ts";
import { origin, password } from "./support/env.ts";
import { mailToken, verifyEmailLinkToken } from "./support/mail.ts";
import { settleNavigation } from "./support/navigation.ts";
import { expectAccessible } from "./support/page-checks.ts";

const flow = { annotation: { type: "flow", description: "AUTH-001" } };

const ada = {
  firstName: "Ada",
  lastName: "Lovelace",
  workspaceName: "Analytical circle",
};

/** Fills in the sign-up page by keyboard, field after field, and sends it. */
async function signUp(
  page: Page,
  person: typeof ada & { readonly email: string },
): Promise<void> {
  await page.goto("/auth/sign-up");
  const button = page.getByRole("button", { name: "Create account" });
  await expect(button).toBeEnabled();
  await page.getByLabel("First name").focus();
  for (
    const [label, value] of [
      ["First name", person.firstName],
      ["Last name", person.lastName],
      ["Email", person.email],
      ["Workspace name", person.workspaceName],
      ["Password", password],
    ] as const
  ) {
    await expect(page.getByLabel(label)).toBeFocused();
    await page.keyboard.type(value);
    await page.keyboard.press("Tab");
  }
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Check your email",
  );
}

const linkTo = (token: string) =>
  `/auth/verify-email?token=${encodeURIComponent(token)}`;

test(
  "[AUTH-001] creates the first workspace once its owner's address is confirmed",
  flow,
  async ({ page, request, browserName }) => {
    const email = `auth-001-${browserName}-${Date.now()}@example.test`;
    await page.goto("/auth/sign-up");
    await expectAccessible(page, { networkIdle: true });
    await signUp(page, { ...ada, email });

    const token = await mailToken(request, email, verifyEmailLinkToken);
    await page.goto(linkTo(token));
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator("body")).toHaveAttribute(
      "data-page-id",
      "app.today",
    );
    await expect(page.locator("#member-menu [data-workspace-name]")).toHaveText(
      ada.workspaceName,
    );
    await settleNavigation(page);

    // An empty workspace asks for a few names, and Today begins with them.
    const start = page.getByRole("heading", {
      level: 1,
      name: "Who do you want to keep up with?",
    });
    await expect(start).toBeVisible();
    await expectAccessible(page);
    await page.getByLabel("Name 1", { exact: true }).fill("John Doe");
    await page.getByLabel("How often, John Doe").selectOption("Every 2 weeks");
    await page.getByLabel("Name 2", { exact: true }).fill("Jane");
    await page.getByRole("button", { name: "Add 2 people" }).click();
    await expect(start).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Recently opened" }))
      .toContainText("John Doe");
    await expect(page.getByRole("region", { name: "Next to reach out" }))
      .toContainText("John Doe");
    expect(databaseValue(
      `select string_agg(concat_ws(' ', person.given_name, person.family_name, cadence.interval_count, cadence.interval_unit), ', ' order by person.given_name)
      from crm.people person
      join crm.workspaces workspace on workspace.id = person.workspace_id
      join crm.users owner on owner.id = workspace.created_by_user_id
      left join crm.stay_in_touch_cadences cadence on cadence.person_id = person.id
      where owner.email = ${sqlLiteral(email)}`,
    )).toMatch(/^Jane ?, John Doe 2 week$/);

    // The link works once.
    await page.goto(linkTo(token));
    await expect(page.getByRole("link", { name: "Sign up again" }))
      .toBeVisible();
    await expect(page).toHaveURL(/\/auth\/verify-email$/);
  },
);

test(
  "[AUTH-001] answers an existing address like a new one, and refuses an invented link",
  flow,
  async ({ page, request, browserName }) => {
    const email =
      `auth-001-duplicate-${browserName}-${Date.now()}@example.test`;
    await register(request, { ...ada, email });

    // SECA-02: the page cannot tell an existing address from a new one.
    await signUp(page, { ...ada, email: email.toUpperCase() });
    await expect(page.getByRole("status")).not.toContainText(/already/i);

    await page.goto(linkTo("long-enough-but-made-up-000000000000000000000000"));
    await expect(page.getByRole("link", { name: "Sign up again" }))
      .toBeVisible();
  },
);

test(
  "[AUTH-001] shows a hostile owner and workspace name as text",
  flow,
  async ({ page, request, browserName }) => {
    const email = `auth-001-xss-${browserName}-${Date.now()}@example.test`;
    const payload = '<img src=x onerror="window.__kinshipXss=1">';
    // Registered from the page's own browser, which keeps the verifier cookie
    // that the confirmation below presents.
    await register(page.request, {
      email,
      firstName: payload,
      lastName: "",
      workspaceName: payload,
    });
    const token = await mailToken(request, email, verifyEmailLinkToken);
    await page.goto(linkTo(token));
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator("#member-menu [data-workspace-name]")).toHaveText(
      payload,
    );
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => "__kinshipXss" in window)).toBe(false);
  },
);

test(
  "[AUTH-001] confirming in another browser asks for a password before sign-in",
  flow,
  async ({ browser, page, request, browserName }) => {
    const email =
      `auth-001-other-browser-${browserName}-${Date.now()}@example.test`;
    const chosenPassword = "a different passphrase chosen later";
    // Browser A registers, and keeps the verifier cookie to itself.
    await signUp(page, { ...ada, email });
    const token = await mailToken(request, email, verifyEmailLinkToken);

    // Browser B opens the mailed link without that cookie (SECA-01).
    const other = await browser.newContext({
      baseURL: origin,
      ignoreHTTPSErrors: true,
    });
    try {
      const otherPage = await other.newPage();
      // The page navigates as soon as it reads the answer, so the answer is
      // captured on its way through rather than read back afterwards.
      let verified: { status: number; body: { status?: string } } | undefined;
      await otherPage.route("**/api/v1/email-verifications", async (route) => {
        const response = await route.fetch();
        verified = {
          body: await response.json() as { status?: string },
          status: response.status(),
        };
        await route.fulfill({ response });
      });
      // The reset page opens with the token, then reads it and removes it from
      // the address; a static page (ADR 0007) can do that before a URL poll
      // looks, so the navigation itself is awaited.
      const openedWithToken = otherPage.waitForEvent("framenavigated", {
        predicate: (frame) =>
          frame === otherPage.mainFrame() &&
          /\/auth\/reset-password\?token=/.test(frame.url()),
      });
      await otherPage.goto(linkTo(token));
      await openedWithToken;
      await expect(otherPage).toHaveURL(/\/auth\/reset-password$/);
      expect(verified).toEqual({
        body: expect.objectContaining({ status: "password-required" }),
        status: 200,
      });
      await expect(otherPage.locator("body")).toHaveAttribute(
        "data-page-id",
        "auth.reset",
      );
      await otherPage.getByLabel("New password").fill(chosenPassword);
      await otherPage.getByRole("button", { name: "Save password" }).click();
      await expect(otherPage).toHaveURL(/\/auth\/sign-in$/);

      // The password it was registered with was discarded on the way.
      await otherPage.getByLabel("Email").fill(email);
      await otherPage.getByLabel("Password").fill(password);
      await otherPage.getByRole("button", { name: "Sign in" }).click();
      await expect(otherPage.getByRole("status")).toBeFocused();
      await expect(otherPage).toHaveURL(/\/auth\/sign-in$/);

      await otherPage.getByLabel("Password").fill(chosenPassword);
      await otherPage.getByRole("button", { name: "Sign in" }).click();
      await otherPage.waitForURL(/\/app(?:$|\/compliance)/);
    } finally {
      await other.close();
    }
  },
);
