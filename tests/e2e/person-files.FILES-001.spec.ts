import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  addPersonDetail,
  chooseFor,
  openPerson,
  saveDialog,
} from "./support/profile.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[FILES-001] keeps a document with a person, holds back a false picture, and deletes a file",
  {
    annotation: [
      { type: "flow", description: "FILES-001" },
      { type: "leaf", description: "APP-007A" },
    ],
  },
  async ({ browserName, page, request }) => {
    page.setDefaultTimeout(10_000);
    const email = `files-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "File",
      lastName: "Keeper",
      workspaceName: "File circle",
    }, bareToken);
    await signIn(page, email);
    const ada = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await openPerson(page, ada);
    const files = page.getByRole("region", { name: "Photos and documents" });
    await expect(files).toHaveCount(0);

    let dialog = await addPersonDetail(page, "Photo or document");
    await dialog.getByLabel("File").setInputFiles({
      buffer: Buffer.from("%PDF-1.7 person care plan"),
      mimeType: "application/pdf",
      name: "care-plan.pdf",
    });
    await expect(dialog.getByLabel("Title")).toHaveValue("care-plan");
    await dialog.getByLabel("Title").fill("Care plan");
    await saveDialog(dialog);
    await page.reload();
    const plan = files.getByRole("link", { name: "Care plan" });
    const kept = await page.request.get((await plan.getAttribute("href"))!);
    expect(kept.status()).toBe(200);
    expect(await kept.text()).toBe("%PDF-1.7 person care plan");

    // What is not the picture it claims to be is kept, but nobody opens it.
    await files.getByRole("button", { name: "File" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("File").setInputFiles({
      buffer: Buffer.from("not-a-jpeg"),
      mimeType: "image/jpeg",
      name: "Portrait.jpg",
    });
    await saveDialog(dialog);
    await expect(files.getByText(/didn’t pass the safety check/u))
      .toBeVisible();
    await expect(files.getByRole("link")).toHaveCount(1);
    await expectAccessible(page);

    await chooseFor(page, "Care plan", "Delete");
    await answerQuestion(page, "Delete file");
    await expect(plan).toHaveCount(0);
    await page.reload();
    await expect(files.getByText("Portrait")).toBeVisible();
    await expect(plan).toHaveCount(0);

    // It is found under the person it belongs to and nobody else.
    const { files: [portrait] } = await (await page.request.get(
      `${origin}/api/v1/people/${ada}/files`,
    )).json() as { files: { fileId: string }[] };
    const elsewhere = await page.request.get(
      `${origin}/api/v1/people/${crypto.randomUUID()}/files/${
        portrait!.fileId
      }/content`,
    );
    expect(elsewhere.status()).toBe(404);
  },
);
