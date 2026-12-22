import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { choosePersonAction, openPerson } from "./support/profile.ts";
import { openAdd } from "./support/shell.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[INTERACTION-001] writes down an evening with two people, and a note worth keeping",
  { annotation: { type: "flow", description: "INTERACTION-001" } },
  async ({ browserName, page, request }) => {
    page.setDefaultTimeout(10_000);
    const email = `interactions-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Interaction",
      lastName: "Writer",
      workspaceName: "Shared history",
    }, bareToken);
    await signIn(page, email);
    const api = page.request;
    const ada = await createPerson(api, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    const grace = await createPerson(api, {
      familyName: "Hopper",
      givenName: "Grace",
    });
    const history = page.getByRole("region", { name: "History" });
    const entry = (words: string) =>
      history.getByRole("listitem").filter({ hasText: words });

    // From wherever the member is, with everyone who was there.
    await openAdd(page, "Log contact");
    const dialog = page.getByRole("dialog", { name: "Log contact" });
    await dialog.getByText("Met up", { exact: true }).click();
    await dialog.getByRole("button", { name: "Choose who" }).click();
    for (const name of ["Ada Lovelace", "Grace Hopper"]) {
      await page.keyboard.type(name.slice(0, 3));
      await expect(page.getByRole("option", { name })).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(dialog.getByRole("button", { name: `Remove ${name}` }))
        .toBeVisible();
    }
    await page.keyboard.press("Tab");
    await dialog.getByRole("button", { name: "Yesterday" }).click();
    await dialog.getByLabel("What did you do?").fill(
      "Designed a compiler together\nCompared notes over tea.",
    );
    await dialog.getByRole("button", { name: "Category" }).click();
    await page.getByRole("option", { name: "Coffee or drinks" }).click();
    await dialog.getByRole("button", { name: "Feeling" }).click();
    await page.keyboard.type("fond");
    await page.getByRole("option", { name: "fondness" }).click();
    await page.keyboard.press("Tab");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();

    // It stands on both their pages, each naming the other.
    await openPerson(page, grace, "activities");
    await expect(entry("Designed a compiler together"))
      .toContainText("with Ada Lovelace · coffee or drinks · fondness");
    await openPerson(page, ada);
    await expect(entry("Designed a compiler together"))
      .toContainText("with Grace Hopper · coffee or drinks · fondness");
    await expect(entry("Compared notes over tea.")).toBeVisible();

    // What is worth keeping is pinned, and stays at the top.
    const known = page.getByRole("region", { name: "Good to know" });
    await history.getByRole("button", { name: "Note" }).click();
    await history.getByLabel("What do you want to remember?")
      .fill("Takes their tea without milk");
    await history.getByRole("button", { name: "Pin" }).click();
    await history.getByRole("button", { name: "Save" }).click();
    await expect(entry("Takes their tea without milk")).toBeVisible();
    await page.reload();
    await expect(known).toContainText("Takes their tea without milk");
    await expect(entry("Takes their tea without milk")).toBeVisible();
    await expectAccessible(page);

    await choosePersonAction(page, "Report by year");
    await expect(page).toHaveURL(new RegExp(`${ada}/activity-report$`, "u"));
    await expect(page.getByRole("main"))
      .toContainText("Designed a compiler together");

    // Today hears of both.
    const today = async (list: string) =>
      await (await api.get(`${origin}/api/v1/today/${list}`)).text();
    expect(await today("recent-activity"))
      .toContain("Designed a compiler together");
    expect(await today("favorite-notes"))
      .toContain("Takes their tea without milk");

    // Nobody from elsewhere can be put among those who came.
    const foreign = await api.post(`${origin}/api/v1/interactions`, {
      data: {
        happenedAt: new Date().toISOString(),
        kind: "activity",
        participantIds: [ada, crypto.randomUUID()],
        requestId: crypto.randomUUID(),
        summary: "Intrusion",
      },
      headers: { origin },
    });
    expect(foreign.status()).toBe(404);
  },
);
