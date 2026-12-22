import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "./support/test.ts";
import { deletePerson, registerVerified } from "./support/api.ts";
import { databaseValue, sqlLiteral } from "./support/database.ts";
import { chooseImport, expectImportStep } from "./support/import-page.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { submitSignIn } from "./support/sign-in.ts";

const fixture = (name: string, mimeType: string) => ({
  buffer: readFileSync(resolve(process.cwd(), "tests/e2e/fixtures", name)),
  mimeType,
  name,
});

test("[IMPORT-002] imports contacts from vCard and CSV without duplicates", {
  annotation: [{ type: "flow", description: "IMPORT-002" }],
}, async ({ browserName, page, request }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const email = `contacts-${browserName}-${Date.now()}@example.test`;
  await registerVerified(request, {
    email,
    firstName: "Contacts",
    lastName: "Admin",
    workspaceName: "Contacts circle",
  }, bareToken);
  await submitSignIn(page, email);
  const workspaceId = databaseValue(
    `select w.id::text from crm.workspaces w join crm.users u on u.id = w.created_by_user_id where u.email = ${
      sqlLiteral(email)
    }`,
  );
  const people = () =>
    databaseValue(
      `select count(*)::text from crm.people where workspace_id = '${workspaceId}'::uuid`,
    );
  const bringIn = (name: string) =>
    page.getByRole("button", { exact: true, name }).click();
  const chooseVCard = async () => {
    await chooseImport(page, fixture("contacts.vcf", "text/vcard"));
    await expectImportStep(page, "2 people in contacts.vcf");
    await expect(page.getByText("Photos (1)")).toBeVisible();
  };

  await chooseVCard();
  await expectAccessible(page);
  await bringIn("Import 2 people");
  await expectImportStep(page, "2 people imported");
  expect(people()).toBe("2");

  await chooseVCard();
  await expect(page.getByText("2 people who are here already")).toBeVisible();
  await bringIn("Import anyway");
  await expect(page.getByText("2 people were here already.")).toBeVisible();
  expect(people()).toBe("2");

  // Somebody who was deleted stays deleted (REL-065).
  await deletePerson(
    page.request,
    databaseValue(
      `select id::text from crm.people where workspace_id = '${workspaceId}'::uuid and given_name = 'Charles'`,
    ),
  );
  await chooseVCard();
  await expect(page.getByText("1 person deleted here, who stays deleted"))
    .toBeVisible();
  await bringIn("Import anyway");
  await expect(
    page.getByText(
      "1 person was here already. 1 person was deleted here and stays deleted.",
    ),
  ).toBeVisible();
  expect(people()).toBe("2");

  const chooseCsv = async () => {
    await chooseImport(page, fixture("contacts.csv", "text/csv"));
    await expectImportStep(page, "What is in each column?");
  };
  const sayColumns = async () => {
    await expect(page.getByLabel("E-mail")).toHaveValue("email");
    await expect(page.getByLabel("Shoe size")).toHaveValue("ignore");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("1 row without a name, email, or phone"))
      .toBeVisible();
    await expect(page.getByText("1 row that is in the file twice"))
      .toBeVisible();
  };
  await chooseCsv();
  await expect(page.getByText("grace@example.com, alan@example.com"))
    .toBeVisible();
  await expectAccessible(page);
  await sayColumns();
  await bringIn("Import 2 people");
  await expectImportStep(page, "2 people imported");
  expect(people()).toBe("4");

  // A CSV left at its columns goes on from the list of past imports.
  await chooseCsv();
  await page.goto("/app/settings/import");
  await expect(page.locator("body")).toHaveAttribute(
    "data-page-id",
    "settings.import",
  );
  await page.getByRole("link", { name: /4 rows.*Not finished/ }).click();
  await expectImportStep(page, "What is in each column?");
  await sayColumns();
  await bringIn("Import anyway");
  await expect(page.getByText("2 people were here already.")).toBeVisible();
  expect(people()).toBe("4");
});
