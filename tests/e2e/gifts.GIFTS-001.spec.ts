import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  addPersonDetail,
  choosePersonAction,
  openPerson,
  saveDialog,
} from "./support/profile.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

/** A picture of one point, which the safety check lets pass. */
const RECEIPT = {
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  ),
  mimeType: "image/png",
  name: "receipt.png",
};

/** The gifts and the money on the page of a person, one row, and its menu. */
function onPage(page: Page) {
  const money = page.getByRole("region", { name: "Gifts and money" });
  return {
    choose: async (row: Locator, item: string) => {
      await row.getByRole("button").click();
      await page.getByRole("menuitem", { name: item }).click();
    },
    money,
    row: (words: string | RegExp) =>
      money.getByRole("listitem").filter({ hasText: words }),
  };
}

test(
  "[GIFTS-001] keeps a gift for somebody, and a debt until it is settled",
  {
    annotation: [
      { type: "flow", description: "GIFTS-001" },
      { type: "leaf", description: "APP-007B" },
    ],
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const email = `gifts-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Gift",
      lastName: "Keeper",
      workspaceName: "Gift circle",
    }, bareToken);
    await signIn(page, email);
    const api = page.request;
    const ada = await createPerson(api, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await createPerson(api, { familyName: "Hopper", givenName: "Grace" });
    const uploaded = await api.post(`${origin}/api/v1/people/${ada}/files`, {
      data: Buffer.from("%PDF-1.7 gift receipt"),
      headers: {
        "Content-Type": "application/pdf",
        origin,
        "X-File-Kind": "document",
        "X-File-Name": "gift.pdf",
        "X-File-Title": "Gift receipt",
      },
    });
    expect(uploaded.status()).toBe(201);
    const { choose, money, row } = onPage(page);
    const lunch = row("Lunch");
    const photoBook = row("Photo book");
    const opens = async (href: string | null) =>
      expect((await api.get(href!)).status()).toBe(200);

    // A gift from Ada to Grace, with the paper that belongs to it.
    await openPerson(page, ada);
    let dialog = await addPersonDetail(page, "Gift");
    await dialog.getByLabel("What is it?").fill("Photo book");
    await dialog.getByRole("button", { name: "Planned" }).click();
    await dialog.getByLabel("What it costs").fill("49.50");
    await dialog.getByLabel("Currency").selectOption("EUR");
    await dialog.getByRole("button", { name: "For someone close to them" })
      .click();
    await dialog.getByRole("button", { name: "Choose who" }).click();
    await page.keyboard.type("Grace");
    await page.getByRole("option", { name: "Grace Hopper" }).click();
    await dialog.getByRole("button", { name: "Photo or document" }).click();
    await dialog.getByLabel("Photo or document")
      .selectOption({ label: "Gift receipt" });
    await saveDialog(dialog);
    await expect(photoBook).toContainText("Planned");
    await expect(photoBook).toContainText("for Grace Hopper");
    await expect(photoBook).toContainText("€49.50");
    await choose(photoBook, "Mark as given");
    await expect(photoBook).toContainText("Given");
    await page.reload();
    await expect(photoBook).toContainText("Given");
    await photoBook.getByRole("button").click();
    await opens(
      await page.getByRole("menuitem", { name: "Open “Gift receipt”" })
        .getAttribute("href"),
    );
    await page.keyboard.press("Escape");

    // What was given does not turn into an idea again.
    const gifts = `${origin}/api/v1/people/${ada}/gifts`;
    const [saved] = (await (await api.get(gifts)).json() as {
      gifts: Array<{ id: string }>;
    }).gifts;
    const back = await api.patch(`${gifts}/${saved!.id}/status`, {
      data: { status: "idea" },
      headers: { origin },
    });
    expect(back.status()).toBe(409);

    // A debt stays open until it is settled, with a photo of the receipt.
    await money.getByRole("button", { exact: true, name: "Money" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("How much").fill("24.50");
    await dialog.getByLabel("Currency").selectOption("EUR");
    await dialog.getByLabel("What for").fill("Lunch");
    await saveDialog(dialog);
    await expect(money).toContainText("Ada owes €24.50");
    await choose(lunch, "Settle");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(lunch).toContainText("Ada owes");
    await choose(lunch, "Settle");
    await dialog.getByLabel("How it was settled").fill("By bank transfer");
    await dialog.getByLabel("Photo of a receipt").setInputFiles(RECEIPT);
    await dialog.getByRole("button", { exact: true, name: "Settle" }).click();
    await expect(dialog).toBeHidden();
    await expect(lunch).toBeHidden();
    await expect(money.getByRole("heading")).toBeFocused();

    // How it was settled is kept, also when it is opened and settled again.
    await page.reload();
    await money.getByRole("button", { name: "Show 1 settled or archived" })
      .click();
    await expect(lunch).toContainText("Settled");
    await choose(lunch, "Details");
    await expect(dialog).toContainText("By bank transfer");
    await opens(
      await dialog.getByRole("link", { name: "receipt.png" })
        .getAttribute("href"),
    );
    await dialog.getByRole("button", { name: "Done" }).click();
    await choose(lunch, "Open again");
    await expect(lunch).toContainText("Ada owes");
    await choose(lunch, "Settle");
    await dialog.getByRole("button", { exact: true, name: "Settle" }).click();
    await expect(lunch).toContainText("Settled");
    await choose(lunch, "Details");
    await expect(dialog.getByRole("listitem")).toHaveCount(2);
    await expect(dialog).toContainText("By bank transfer");

    // Deleting it asks once, and takes its history along.
    await dialog.getByRole("button", { name: "Delete" }).click();
    await answerQuestion(page, "Delete");
    await expect(lunch).toHaveCount(0);
    await expectAccessible(page);
  },
);

test(
  "[GIFTS-001] charges what is owed every month, from the day it began",
  { annotation: { type: "flow", description: "GIFTS-001" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const email = `monthly-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Gift",
      lastName: "Keeper",
      workspaceName: "Monthly circle",
    }, bareToken);
    await signIn(page, email);
    const ada = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    const { choose, money, row } = onPage(page);
    const charges = row(/Gym membership for /u);
    const rule = row(/Gym membership every month/u);
    const firstOf = (monthsAgo: number) => {
      const day = new Date();
      day.setUTCDate(1);
      day.setUTCMonth(day.getUTCMonth() - monthsAgo);
      return day.toISOString().slice(0, 10);
    };

    // It began two months ago, so three are due by now, each its own debt.
    await openPerson(page, ada);
    const dialog = await addPersonDetail(page, "Money owed");
    await dialog.getByLabel("How much").fill("30");
    await dialog.getByLabel("Currency").selectOption("EUR");
    await dialog.getByLabel("What for").fill("Gym membership");
    await dialog.getByRole("button", { name: "Again and again" }).click();
    await dialog.getByLabel("On which day of the month").fill("1");
    await dialog.getByLabel("From", { exact: true }).fill(firstOf(2));
    await saveDialog(dialog);
    await expect(charges).toHaveCount(3);
    await expect(money).toContainText("Ada owes €90.00");

    // Beginning earlier adds what was missed, and leaves the others alone.
    await choose(rule, "Edit");
    await dialog.getByLabel("On which day of the month").fill("2");
    await dialog.getByLabel("From", { exact: true }).fill(firstOf(4));
    await saveDialog(dialog);
    await expect(charges).toHaveCount(5);

    // One of them can go, and stays away when it is paused and goes on.
    await choose(charges.first(), "Edit");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("alertdialog"))
      .toContainText("still added when they are due");
    await answerQuestion(page, "Delete");
    await expect(charges).toHaveCount(4);
    await choose(rule, "Edit");
    await dialog.getByRole("button", { name: "Pause it" }).click();
    await expect(rule).toContainText("paused");
    await page.reload();
    await expect(rule).toContainText("paused");
    await choose(rule, "Edit");
    await dialog.getByRole("button", { name: "Start it again" }).click();
    await expect(rule).toContainText("next");
    await expect(charges).toHaveCount(4);

    // With Ada archived all of it can only be read.
    await choosePersonAction(page, "Archive");
    await expect(page.getByRole("note")).toBeVisible();
    await expect(charges).toHaveCount(4);
    await expect(money.getByRole("button", { exact: true, name: "Money" }))
      .toHaveCount(0);
    await expect(rule.getByRole("button")).toHaveCount(0);
  },
);
