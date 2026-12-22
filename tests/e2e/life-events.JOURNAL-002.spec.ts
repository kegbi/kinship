import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  addPersonDetail,
  chooseFor,
  choosePersonAction,
  openPerson,
  saveDialog,
} from "./support/profile.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[JOURNAL-002] adds, changes, and removes the big things in somebody's life",
  { annotation: { type: "flow", description: "JOURNAL-002" } },
  async ({ browserName, page, request }) => {
    page.setDefaultTimeout(10_000);
    const email = `life-events-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Milestone",
      lastName: "Keeper",
      workspaceName: "Life events circle",
    }, bareToken);
    await signIn(page, email);
    const ada = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await openPerson(page, ada, "life-events");
    const history = page.getByRole("region", { name: "History" });
    const entry = (words: string) =>
      history.getByRole("listitem").filter({ hasText: words });

    // Only the month is known, so only the month is said.
    let dialog = await addPersonDetail(page, "Something big in their life");
    await dialog.getByLabel("What happened?").fill("Moved to Lisbon");
    await dialog.getByLabel("Month").selectOption({ label: "June" });
    await dialog.getByLabel("Year").fill("2019");
    await expectAccessible(page);
    await saveDialog(dialog);
    await expect(entry("Moved to Lisbon")).toContainText("Jun");
    await expect(history.getByRole("heading", { name: "2019" })).toBeVisible();

    // Its kind may be all there is to say.
    dialog = await addPersonDetail(page, "Something big in their life");
    const kind = dialog.getByRole("combobox", { name: "Kind" });
    const graduation = await kind.locator("option").nth(1).innerText();
    await kind.selectOption({ label: graduation });
    await dialog.getByLabel("Year").fill("2011");
    await saveDialog(dialog);
    await expect(entry(graduation)).toBeVisible();

    await chooseFor(page, "Moved to Lisbon", "Edit");
    dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Year")).toHaveValue("2019");
    await dialog.getByLabel("What happened?").fill("Moved to Porto");
    await saveDialog(dialog);
    await expect(entry("Moved to Lisbon")).toHaveCount(0);
    await page.reload();
    await expect(entry("Moved to Porto")).toContainText("Jun");
    await expect(entry(graduation)).toBeVisible();

    await chooseFor(page, "Moved to Porto", "Delete");
    await answerQuestion(page, "Cancel");
    await expect(entry("Moved to Porto")).toBeVisible();
    await chooseFor(page, "Moved to Porto", "Delete");
    await answerQuestion(page, "Delete event");
    await expect(entry("Moved to Porto")).toHaveCount(0);
    await page.reload();
    await expect(entry(graduation)).toBeVisible();
    await expect(entry("Moved to Porto")).toHaveCount(0);

    // Of somebody archived it can only be read, and of a stranger not at all.
    await choosePersonAction(page, "Archive");
    await expect(page.getByRole("note")).toBeVisible();
    await expect(entry(graduation)).toBeVisible();
    await expect(history.getByRole("button", { name: /^More for/u }))
      .toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add a detail" }))
      .toHaveCount(0);
    const foreign = await page.request.post(
      `${origin}/api/v1/people/${crypto.randomUUID()}/life-events`,
      {
        data: { name: "Intrusion", precision: "unknown" },
        headers: { origin },
      },
    );
    expect(foreign.status()).toBe(404);
  },
);
