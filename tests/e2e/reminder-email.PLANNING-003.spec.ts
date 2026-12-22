import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { mailOrigin, origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { openPerson } from "./support/profile.ts";
import {
  addReminder,
  ageDueReminder,
  bringReminderDue,
  upcomingSendTime,
} from "./support/reminders.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * How long a due reminder's email may take to arrive: a few five-second worker
 * ticks, the SMTP hand-off, and Mailpit indexing it.
 */
const DELIVERY_MARGIN_MS = 60_000;

/** Longer than two worker ticks, each of which would claim what is due. */
const HELD_MS = 12_000;

/** The text of a message to `email` in Mailpit that matches `pattern`. */
async function findMail(
  request: APIRequestContext,
  email: string,
  pattern: RegExp,
): Promise<string | undefined> {
  const response = await request.get(
    `${mailOrigin}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
  );
  const body = await response.json() as { messages?: Array<{ ID: string }> };
  for (const message of body.messages ?? []) {
    const detail = await request.get(
      `${mailOrigin}/api/v1/message/${message.ID}`,
    );
    const content = await detail.json() as { Text?: string };
    if (content.Text && pattern.test(content.Text)) return content.Text;
  }
  return undefined;
}

/** Polls Mailpit for that message while the worker delivers it. */
async function reminderMail(
  request: APIRequestContext,
  email: string,
  pattern: RegExp,
): Promise<string> {
  let text: string | undefined;
  await expect.poll(async () => {
    text = await findMail(request, email, pattern);
    return text;
  }, { timeout: DELIVERY_MARGIN_MS }).toBeTruthy();
  return text!;
}

/** Chooses reminders by email, and at what time all of a day's come at once. */
async function chooseEmail(page: Page, digestTime: string): Promise<void> {
  await page.goto("/app/settings/preferences");
  await page.getByLabel("Remind me").selectOption({ label: "By email" });
  await page.getByLabel("Daily digest").fill(digestTime);
  await page.getByRole("button", { exact: true, name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/u }))
    .toBeVisible();
}

test(
  "[PLANNING-003] gets a reminder by email with a link to the person, then a daily digest",
  { annotation: { type: "flow", description: "PLANNING-003" } },
  async ({ browserName, page, request }) => {
    test.setTimeout(240_000);
    page.setDefaultTimeout(10_000);
    const email = `reminder-email-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Reminder",
      lastName: "Reader",
      workspaceName: "Email reminders",
    }, bareToken);
    await signIn(page, email);
    const ada = await createPerson(page.request, {
      familyName: "Lovelace",
      givenName: "Ada",
    });
    const personLink = `${origin}/app/people/${ada}`;

    // Without a digest each is sent when it is due.
    await chooseEmail(page, "");
    await expectAccessible(page);
    await openPerson(page, ada);
    const immediateAt = upcomingSendTime();
    await addReminder(page, "Email Ada once", immediateAt);
    bringReminderDue(email, "Email Ada once", immediateAt);
    const immediate = await reminderMail(request, email, /Email Ada once/u);
    expect(immediate).toContain(personLink);

    // One that is due since the last digest waits for the next, and those due
    // before a digest come in it together. The last digest was five minutes
    // ago throughout, read in UTC.
    const digestAt = new Date(Date.now() - 5 * 60_000);
    await chooseEmail(page, digestAt.toISOString().slice(11, 16));
    await openPerson(page, ada);
    const digestDue = upcomingSendTime();
    await addReminder(page, "Digest Ada later", digestDue);
    bringReminderDue(email, "Digest Ada later", digestDue);
    await page.waitForTimeout(HELD_MS);
    expect(await findMail(request, email, /Digest Ada later/u))
      .toBeUndefined();
    ageDueReminder(email, "Digest Ada later");
    const digest = await reminderMail(
      request,
      email,
      /You have 1 reminder due\.[\s\S]*Digest Ada later/u,
    );
    expect(digest).toContain(personLink);
    expect(digest).not.toContain("Email Ada once");
  },
);
