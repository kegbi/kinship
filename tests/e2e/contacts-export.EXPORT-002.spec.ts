import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { exportAs, savedFile } from "./support/export-page.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { signInAcceptingCompliance } from "./support/sign-in.ts";

test("[EXPORT-002] exports contacts as a CSV archive and one vCard file", {
  annotation: [{ type: "flow", description: "EXPORT-002" }],
}, async ({ browserName, page, request }) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(20_000);
  const email = `contacts-export-${browserName}-${Date.now()}@example.test`;
  await registerVerified(request, {
    email,
    firstName: "Export",
    lastName: "Admin",
    workspaceName: "Contacts export circle",
  }, bareToken);
  await signInAcceptingCompliance(page, email);
  const ada = await createPerson(page.request, {
    familyName: "Lovelace",
    givenName: "Ada",
  });
  await createPerson(page.request, { givenName: "=SUM(1+1)" });

  await page.goto("/app/settings/export");
  await expect(page.locator("body")).toHaveAttribute(
    "data-page-id",
    "settings.export",
  );
  await expect(page.getByRole("button", { exact: true, name: "Export" }))
    .toBeVisible();
  await expectAccessible(page);

  const csv = await exportAs(page, "Spreadsheet (CSV)");
  expect(csv.name).toMatch(/\.zip$/);
  const archive = csv.bytes.toString("utf8");
  expect(archive.startsWith("PK")).toBe(true);
  for (
    const name of [
      "people.csv",
      "contact_methods.csv",
      "dates.csv",
      "manifest.json",
    ]
  ) expect(archive).toContain(name);
  expect(archive).toContain(`${ada},Ada,,Lovelace`);
  expect(archive).toContain("'=SUM(1+1)");
  expect(archive).not.toMatch(/,=SUM/);

  const vcard = await exportAs(page, "Address book (vCard)");
  expect(vcard.name).toMatch(/\.vcf$/);
  const cards = vcard.bytes.toString("utf8");
  expect(cards.match(/BEGIN:VCARD/g)).toHaveLength(2);
  expect(cards).toContain("FN:Ada Lovelace");

  // The address of a file works once; the page asks for a new one each time.
  expect((await page.request.get(csv.url)).status()).toBe(410);
  const past = page.getByRole("listitem").filter({ hasText: "2 people" });
  await expect(past).toHaveCount(2);
  const again = await savedFile(
    page,
    () =>
      past.filter({ hasText: "Spreadsheet (CSV)" })
        .getByRole("button", { name: "Download" }).click(),
  );
  expect(again.name).toBe(csv.name);
});
