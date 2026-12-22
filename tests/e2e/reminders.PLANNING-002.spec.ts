import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import {
  choosePersonAction,
  openPerson,
  saveDialog,
} from "./support/profile.ts";
import {
  addReminder,
  bringReminderDue,
  upcomingSendTime,
} from "./support/reminders.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[PLANNING-002] is reminded once, pauses a weekly one, and keeps in touch",
  { annotation: { type: "flow", description: "PLANNING-002" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(10_000);
    const email = `reminders-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Reminder",
      lastName: "Writer",
      workspaceName: "Reminder circle",
    }, bareToken);
    await signIn(page, email);
    const ada = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    await openPerson(page, ada);
    const head = page.locator("#person-head");
    const ahead = page.getByRole("region", { name: "Coming up" });
    const dialog = page.getByRole("dialog");
    const row = (title: string) =>
      ahead.getByRole("listitem").filter({ hasText: title });

    // One reminder in a few minutes, and one that comes every week.
    const at = upcomingSendTime();
    await addReminder(page, "Call Ada once", at);
    await addReminder(page, "Water the plants", at, "Every week");

    // The weekly one is paused, and is still there to start again.
    await ahead.getByRole("button", { name: "Water the plants" }).click();
    await dialog.getByRole("button", { name: "Pause it" }).click();
    await expect(dialog).toBeHidden();
    await expect(row("Water the plants")).toBeHidden();
    await ahead.getByText("1 paused or past reminder").click();
    await expect(row("Water the plants")).toContainText("paused");

    // How often they want to be in touch, in a rhythm of their own.
    await choosePersonAction(page, "How often to be in touch");
    await dialog.getByRole("button", { name: "Another" }).click();
    await dialog.getByLabel("How many").fill("1");
    await dialog.getByLabel("Days, weeks, months, or years")
      .selectOption({ label: "days" });
    await saveDialog(dialog);
    await expect(head).toContainText("every day");

    await page.reload();
    await expect(head).toContainText("every day");
    const time = row("Call Ada once").locator("time");
    expect(new Date((await time.getAttribute("datetime"))!)).toEqual(at);
    await expectAccessible(page);

    // Its time comes: the worker delivers it, and Today knows of both.
    bringReminderDue(email, "Call Ada once", at);
    const today = async () =>
      await (await page.request.get(`${origin}/api/v1/today/reminders`))
        .json() as {
          cadences: Array<{ person: { name: string } }>;
          reminders: Array<
            { status: string; title: string; visibleAt?: string }
          >;
        };
    await expect.poll(async () => {
      const due = (await today()).reminders
        .find(({ title }) => title === "Call Ada once");
      return due?.visibleAt ? due.status : "waiting";
    }, { timeout: 60_000 }).toBe("sent");
    expect((await today()).cadences.map(({ person }) => person.name))
      .toEqual(["Ada Lovelace"]);

    await page.goto(`${origin}/app`);
    await expect(
      page.getByRole("region", { name: "Agenda" }).getByRole("listitem")
        .filter({ hasText: "Call Ada once" }),
    ).toHaveCount(1);

    // The bell says it, once, and leads back to the person.
    await page.getByRole("button", { name: /^Notifications, 1 unread$/u })
      .click();
    const said = page.getByRole("dialog", { name: "Notifications" })
      .getByRole("link", { name: /Call Ada once/u });
    await expect(said).toHaveCount(1);
    await said.click();
    await expect(page).toHaveURL(new RegExp(`${ada}\\?section=`, "u"));
    await expect(row("Call Ada once")).toBeVisible();
  },
);
