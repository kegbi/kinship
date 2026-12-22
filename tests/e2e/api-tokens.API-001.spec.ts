import { expect, test } from "./support/test.ts";
import { registerVerified } from "./support/api.ts";
import { createToken, revokeToken } from "./support/api-access-page.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { signInAcceptingCompliance } from "./support/sign-in.ts";

test(
  "[API-001] creates, uses, hides, and revokes a scoped personal API token",
  {
    annotation: [
      { type: "flow", description: "API-001" },
      { type: "leaf", description: "APP-010A" },
    ],
  },
  async ({ page, request }) => {
    test.setTimeout(180_000);
    const email = `api-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "API",
      lastName: "Owner",
      workspaceName: "API circle",
    }, bareToken);

    await signInAcceptingCompliance(page, email);
    const session = await (await page.request.get(`${origin}/api/v1/session`))
      .json() as { workspace: { id: string } };
    expect((await page.request.post(`${origin}/api/v1/people`, {
      data: { givenName: "Ada", isPartial: false },
      headers: { origin, "X-Workspace-Id": session.workspace.id },
    })).status()).toBe(201);

    await page.goto("/app/settings/api");
    await expect(page.locator("body")).toHaveAttribute(
      "data-page-id",
      "settings.api-access",
    );
    const secret = await createToken(page, {
      allowed: ["Read people"],
      name: "Desktop",
    });
    await expect(page.getByRole("list", { name: "Tokens" })).toContainText(
      "Read people",
    );

    const programmatic = await page.request.get(`${origin}/api/v1/people`, {
      headers: {
        authorization: `Bearer ${secret}`,
        "X-Workspace-Id": session.workspace.id,
      },
    });
    expect(programmatic.status()).toBe(200);
    expect(await programmatic.text()).toContain("Ada");

    // Nobody sees the secret again; the list says who made the token.
    await page.reload();
    const tokens = page.getByRole("list", { name: "Tokens" });
    await expect(tokens).toContainText("made by API Owner");
    await expect(page.getByLabel("Token", { exact: true })).toHaveCount(0);
    expect(await page.content()).not.toContain(secret);
    await expectAccessible(page);

    await revokeToken(page, "Desktop");
    await page.getByText("Tokens that no longer work").click();
    await expect(page.getByRole("listitem").filter({ hasText: "Desktop" }))
      .toContainText("Revoked today");
    expect((await page.request.get(`${origin}/api/v1/people`, {
      headers: {
        authorization: `Bearer ${secret}`,
        "X-Workspace-Id": session.workspace.id,
      },
    })).status()).toBe(401);
  },
);
