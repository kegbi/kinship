import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { exportAs } from "./support/export-page.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { openPerson, openPersonMenu } from "./support/profile.ts";
import { signInAcceptingCompliance } from "./support/sign-in.ts";

test("[EXPORT-001] exports portable workspace data and a person vCard", {
  annotation: [{ type: "flow", description: "EXPORT-001" }, {
    type: "leaf",
    description: "APP-009B",
  }],
}, async ({ browserName, page, request }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  const email = `export-${browserName}-${Date.now()}@example.test`;
  await registerVerified(request, {
    email,
    firstName: "Export",
    lastName: "Admin",
    workspaceName: "Export circle",
  }, bareToken);
  await signInAcceptingCompliance(page, email);
  const personId = await createPerson(page.request, {
    familyName: "Lovelace",
    givenName: "Ada",
  });

  await page.goto("/app/settings/export");
  await expect(page.locator("body")).toHaveAttribute(
    "data-page-id",
    "settings.export",
  );
  const file = await exportAs(page, "Monica (JSON)");
  expect(file.name).toMatch(/\.json$/);
  await expect(page.getByRole("listitem").filter({ hasText: "1 person" }))
    .toContainText("Monica (JSON)");
  const portable = JSON.parse(file.bytes.toString("utf8")) as {
    format: string;
    tables: { contacts: Array<{ first_name: string }> };
    version: number;
  };
  expect(portable).toMatchObject({ format: "monica-json", version: 1 });
  expect(portable.tables.contacts).toEqual([
    expect.objectContaining({ first_name: "Ada" }),
  ]);
  expect(JSON.stringify(portable)).not.toMatch(/password|secret|storage_key/i);
  await expectAccessible(page);

  await openPerson(page, personId);
  const vcardLink = (await openPersonMenu(page)).getByRole("menuitem", {
    name: "Download as a vCard",
  });
  await expect(vcardLink).toHaveAttribute(
    "href",
    new RegExp(`/api/v1/people/${personId}/vcard\\?workspaceId=`),
  );
  const vcardHref = await vcardLink.getAttribute("href");
  const vcard = await page.request.get(`${origin}${vcardHref}`);
  expect(vcard.status()).toBe(200);
  expect(await vcard.text()).toContain("FN:Ada Lovelace");
});
