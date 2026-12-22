import { expect, test } from "./support/test.ts";
import { registerVerified } from "./support/api.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { answerQuestion } from "./support/questions.ts";
import { signInAcceptingCompliance } from "./support/sign-in.ts";

test("[INTEGRATION-001] configures, retries, resumes, and disables DAV", {
  annotation: [
    { type: "flow", description: "INTEGRATION-001" },
    { type: "leaf", description: "APP-010B" },
  ],
}, async ({ page, request }) => {
  test.setTimeout(180_000);
  const email = `dav-${Date.now()}@example.test`;
  await registerVerified(request, {
    email,
    firstName: "DAV",
    lastName: "Owner",
    workspaceName: "DAV circle",
  }, bareToken);
  await signInAcceptingCompliance(page, email);

  const subscriptionId = "00000000-0000-4000-8000-000000000010";
  let subscription: Record<string, unknown> | undefined;
  let syncs = 0;
  await page.route("**/api/v1/settings/integrations/dav**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "POST" && url.pathname.endsWith("/dav")) {
      const input = request.postDataJSON() as {
        name: string;
        password: string;
        remoteUrl: string;
        username?: string;
      };
      expect(input.password).toBe("remote-secret");
      subscription = {
        id: subscriptionId,
        isActive: true,
        lastOutcome: "never",
        name: input.name,
        remoteUrl: input.remoteUrl,
        ...(input.username ? { username: input.username } : {}),
      };
      return route.fulfill({
        json: { status: "configured", subscription },
        status: 201,
      });
    }
    if (request.method() === "POST" && url.pathname.endsWith("/sync")) {
      syncs += 1;
      subscription = syncs === 1
        ? {
          ...subscription,
          lastError: "dav_sync_failed",
          lastOutcome: "partial",
        }
        : {
          ...subscription,
          lastError: undefined,
          lastOutcome: "success",
          lastSyncedAt: "2026-08-24T12:00:00.000Z",
        };
      return route.fulfill({
        json: {
          processed: syncs,
          status: syncs === 1 ? "partial" : "success",
          subscription,
        },
      });
    }
    if (request.method() === "DELETE") {
      subscription = { ...subscription, isActive: false };
      return route.fulfill({ json: { status: "disabled", subscription } });
    }
    return route.fulfill({
      json: {
        status: "ready",
        subscriptions: subscription ? [subscription] : [],
      },
    });
  });

  await page.goto("/app/settings/integrations");
  await page.getByRole("button", { name: "Add a connection" }).click();
  const form = page.getByRole("dialog", { name: "Add a connection" });
  await form.getByLabel("Name", { exact: true }).fill("Personal DAV");
  await form.getByLabel("Address").fill("https://dav.example.test/collection/");
  await form.getByLabel("User name").fill("ada");
  await form.getByLabel("Password").fill("remote-secret");
  await form.getByRole("button", { name: "Add connection" }).click();

  const connection = page.getByRole("listitem").filter({
    hasText: "Personal DAV",
  });
  await expect(connection).toBeVisible();
  await expect(page.locator("body")).not.toContainText("remote-secret");
  await connection.getByRole("button", { name: "Sync now" }).click();
  await expect(connection).toContainText("Not everything came in");
  await connection.getByRole("button", { name: "Sync now" }).click();
  await expect(connection).toContainText("Synced");
  await page.reload();
  await expect(connection).toContainText("Synced");

  await connection.getByRole("button", { name: "More for Personal DAV" })
    .click();
  await page.getByRole("menuitem", { name: "Turn off" }).click();
  await answerQuestion(page, "Turn off");
  await expect(connection).toContainText("Turned off");
  await expectAccessible(page);
});
