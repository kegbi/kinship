import { type Dialog, expect, type Page } from "@playwright/test";

/**
 * Does `action`, which makes the browser ask whether something may go,
 * answers that, and returns what was asked.
 */
export async function answering(
  page: Page,
  answer: "accept" | "dismiss",
  action: () => Promise<unknown>,
): Promise<Dialog> {
  // The action waits for the answer, so both go on at once.
  const [question] = await Promise.all([
    page.waitForEvent("dialog").then(async (dialog) => {
      await dialog[answer]();
      return dialog;
    }),
    action(),
  ]);
  return question;
}

/**
 * Presses `answer` in the question the page asks before something goes, and
 * waits until it is done and the question has closed. Everything behind an
 * open question is hidden from roles, so looking whether the thing is gone
 * would find it gone at once.
 */
export async function answerQuestion(
  page: Page,
  answer: string,
): Promise<void> {
  const question = page.getByRole("alertdialog");
  await question.getByRole("button", { exact: true, name: answer }).click();
  await expect(question).toBeHidden();
}
