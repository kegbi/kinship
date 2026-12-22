import type { Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { databaseSql, databaseValue, sqlLiteral } from "./support/database.ts";
import { origin } from "./support/env.ts";
import { activateGlobalSearch } from "./support/islands.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  choosePersonAction,
  openPerson,
  saveDialog,
} from "./support/profile.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

/** A decodable one-pixel PNG, so the browser really draws the image. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/** Opens Ada's picture and chooses `buffer` as a PNG called `name`. */
async function choosePicture(page: Page, name: string, buffer: Buffer) {
  await choosePersonAction(page, "Change picture");
  const dialog = page.getByRole("dialog", { name: "Ada’s picture" });
  await dialog.getByLabel("Picture")
    .setInputFiles({ buffer, mimeType: "image/png", name });
  return dialog;
}

test(
  "[PEOPLE-007] gives a person a picture, replaces it, and goes back to initials",
  {
    annotation: [{ type: "flow", description: "PEOPLE-007" }, {
      type: "leaf",
      description: "GAP-045",
    }],
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(15_000);
    const email = `avatars-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Avatar",
      lastName: "Keeper",
      workspaceName: "Avatar circle",
    });
    await signIn(page, email);
    const personId = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await openPerson(page, personId);
    const picture = page.locator("#person-head [data-slot=avatar]");
    const image = picture.locator("img");
    await expect(picture).toHaveText("AL");

    // What only calls itself a picture is held back, and says so.
    let dialog = await choosePicture(
      page,
      "disguised.png",
      Buffer.from("not really a png"),
    );
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toContainText("held for review");
    await expectAccessible(page);

    // A real one becomes hers, and a second one takes its place.
    await dialog.getByLabel("Picture")
      .setInputFiles({ buffer: PIXEL, mimeType: "image/png", name: "ada.png" });
    await saveDialog(dialog);
    await expect(image).toHaveAttribute(
      "src",
      new RegExp(`^/api/v1/people/${personId}/files/[0-9a-f-]+/content$`, "u"),
    );
    const first = (await image.getAttribute("src"))!;
    dialog = await choosePicture(page, "ada-again.png", PIXEL);
    await saveDialog(dialog);
    await expect(image).not.toHaveAttribute("src", first);
    const current = (await image.getAttribute("src"))!;

    // D3: the picture may be reused for a day, privately. The gateway's one
    // nosniff is its only copy (SECA-13); the development site has no such
    // gateway.
    const served = await page.request.get(current);
    expect(served.status()).toBe(200);
    expect(served.headers()["cache-control"]).toBe(
      "private, max-age=86400, immutable",
    );
    if (process.env.E2E_DEV_SHELL !== "1") {
      expect(
        served.headersArray().filter(({ name }) =>
          name.toLowerCase() === "x-content-type-options"
        ).map(({ value }) => value),
      ).toEqual(["nosniff"]);
    }

    // She has the same face wherever she appears.
    const same = page.locator(`img[src="${current}"]`);
    await page.getByRole("button", { name: "Log contact" }).click();
    await expect(page.getByRole("dialog").locator(same)).toBeVisible();
    await openPerson(page, personId);
    await page.goto("/app/people");
    await expect(page.getByRole("main").locator(same)).toBeVisible();
    await activateGlobalSearch(page);
    await page.getByRole("combobox", { name: "Search" }).fill("Ada");
    await expect(
      page.getByRole("option", { name: /Ada Lovelace/u }).locator(same),
    ).toBeVisible();

    // Bytes that went missing from the store leave her initials. The picture
    // is in this browser's cache, so only one that asks again learns of it; a
    // route turns Playwright's cache off for the page.
    const fileId = current.split("/")[6]!;
    const content = `**${current}`;
    await page.route(content, (route) => route.continue());
    databaseSql(
      `update crm.files set storage_key = storage_key || '-gone'
        where id = ${sqlLiteral(fileId)}::uuid`,
    );
    await openPerson(page, personId);
    await expect(picture).toHaveText("AL");
    await expect(image).toHaveCount(0);
    await expect.poll(() =>
      databaseValue(
        `select status from crm.files where id = ${sqlLiteral(fileId)}::uuid`,
      )
    ).toBe("missing");
    await page.unroute(content);

    // Taking a picture away does the same.
    dialog = await choosePicture(page, "ada-restored.png", PIXEL);
    await saveDialog(dialog);
    await expect(image).toHaveCount(1);
    await choosePersonAction(page, "Change picture");
    await dialog.getByRole("button", { name: "Remove picture" }).click();
    await answerQuestion(page, "Remove picture");
    await expect(dialog).toBeHidden();
    await expect(picture).toHaveText("AL");
    await expect(image).toHaveCount(0);

    // Somebody archived keeps the one they have.
    await choosePersonAction(page, "Archive");
    await expect(page.getByRole("note")).toBeVisible();
    const refused = await page.request.put(
      `${origin}/api/v1/people/${personId}/avatar`,
      {
        data: PIXEL,
        headers: {
          "content-type": "image/png",
          origin,
          "X-File-Name": "late.png",
        },
      },
    );
    expect(refused.status()).toBe(409);
  },
);
