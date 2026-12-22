import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { chooseFor, openPerson, saveDialog } from "./support/profile.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[INTERACTION-002] logs a call and a talk, and sees when they last spoke",
  { annotation: { type: "flow", description: "INTERACTION-002" } },
  async ({ browserName, page, request }) => {
    page.setDefaultTimeout(10_000);
    const email = `communications-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Communication",
      lastName: "Writer",
      workspaceName: "Communication circle",
    }, bareToken);
    await signIn(page, email);
    const ada = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await openPerson(page, ada);
    const head = page.locator("#person-head");
    const history = page.getByRole("region", { name: "History" });
    const entry = (words: string) =>
      history.getByRole("listitem").filter({ hasText: words });
    await expect(head).toContainText("Nothing written down yet");

    // They called yesterday.
    await head.getByRole("button", { name: "Log contact" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Call", { exact: true }).click();
    await dialog.getByRole("button", { name: "They called" }).click();
    await dialog.getByRole("button", { name: "Yesterday" }).click();
    await dialog.getByLabel("What did you talk about?")
      .fill("Planned the next visit");
    await dialog.getByRole("button", { name: "Feeling" }).click();
    await page.keyboard.type("fond");
    await page.getByRole("option", { name: "fondness" }).click();
    await page.keyboard.press("Tab");
    await saveDialog(dialog);
    await expect(entry("Planned the next visit"))
      .toContainText("Ada called · fondness");
    await expect(head).toContainText("Last spoke yesterday");

    // A message goes out today, and the answer is added to it.
    await history.getByRole("button", { name: "Message" }).click();
    await history.getByLabel("What was it about?")
      .fill("Travel details\nDid you arrive?");
    await history.getByRole("button", { name: "Sent with" }).click();
    await page.getByRole("option", { name: "Email" }).click();
    await history.getByRole("button", { name: "Save" }).click();
    await expect(entry("Travel details"))
      .toContainText("You wrote · on Email");
    await expect(head).toContainText("Last spoke today");
    await chooseFor(page, "Travel details", "Edit");
    await dialog.getByRole("button", { name: "Message", exact: true }).click();
    await dialog.getByLabel("Message 2", { exact: true })
      .fill("Yes, safely.");
    await expect(dialog.getByLabel("Who wrote message 2")).toHaveValue("them");
    await saveDialog(dialog);
    await expect(entry("Travel details").getByRole("listitem"))
      .toHaveText(["YouDid you arrive?", "AdaYes, safely."]);

    // Who wrote, and what, may be forgotten by now.
    await history.getByRole("button", { name: "Message" }).click();
    await history.getByRole("button", { name: "Save" }).click();
    await expect(history.getByRole("button", { name: "More for Message" }))
      .toBeVisible();

    await page.reload();
    await expect(entry("Planned the next visit")).toBeVisible();
    await expect(entry("Yes, safely.").first()).toBeVisible();
    await expect(history.getByRole("button", { name: "More for Message" }))
      .toBeVisible();
    await expectAccessible(page);

    // An address it was sent to has to be one of theirs.
    const { channelTypes } = await (await page.request.get(
      `${origin}/api/v1/communication-options`,
    )).json() as { channelTypes: Array<{ id: string }> };
    const refused = await page.request.post(`${origin}/api/v1/interactions`, {
      data: {
        channelTypeId: channelTypes[0]!.id,
        contactMethodId: crypto.randomUUID(),
        happenedAt: new Date().toISOString(),
        kind: "conversation",
        personId: ada,
        requestId: crypto.randomUUID(),
      },
      headers: { origin },
    });
    expect(refused.status()).toBe(404);
  },
);
