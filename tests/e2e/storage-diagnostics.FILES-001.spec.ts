import { expect, test } from "./support/test.ts";
import { registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { submitSignIn } from "./support/sign-in.ts";

test(
  "[FILES-001] workspace admins review safe storage diagnostics and file metadata",
  {
    annotation: [
      { type: "flow", description: "FILES-001" },
      { type: "leaf", description: "APP-007C" },
    ],
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(300_000);
    page.setDefaultTimeout(15_000);
    const email = `storage-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Storage",
      lastName: "Admin",
      workspaceName: "Storage circle",
    }, bareToken);
    await submitSignIn(page, email);

    const created = await page.request.post(`${origin}/api/v1/people`, {
      data: { givenName: "Ada", familyName: "Lovelace", isPartial: false },
      headers: { origin },
    });
    const personId = (await created.json() as { person: { id: string } })
      .person.id;
    expect((await page.request.post(
      `${origin}/api/v1/people/${personId}/files`,
      {
        data: Buffer.from("%PDF-1.7 storage settings"),
        headers: {
          "Content-Type": "application/pdf",
          origin,
          "X-File-Kind": "document",
          "X-File-Name": "care-plan.pdf",
          "X-File-Title": "Care plan",
        },
      },
    )).status()).toBe(201);

    await page.goto("/app/settings/storage");
    const main = page.getByRole("main");
    await expect(main).toContainText("1 file");
    await page.getByRole("searchbox", { name: "Find a file" }).fill("Ada");
    const found = page.getByRole("listitem").filter({ hasText: "Care plan" });
    await expect(found.getByRole("link", { name: "Ada Lovelace" }))
      .toBeVisible();
    await expect(main).not.toContainText("storageKey");
    await expectAccessible(page);
  },
);
