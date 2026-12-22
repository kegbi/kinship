import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

test(
  "[PLANNING-001] adds, changes, finishes, drops, and reopens tasks, for someone and for nobody",
  {
    annotation: { type: "flow", description: "PLANNING-001" },
  },
  async ({ browserName, page, request }) => {
    page.setDefaultTimeout(10_000);
    const email = `tasks-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Task",
      lastName: "Writer",
      workspaceName: "Task circle",
    }, bareToken);
    await signIn(page, email);
    const api = page.request;
    const ada = await createPerson(api, {
      familyName: "Lovelace",
      givenName: "Ada",
    });

    const row = (title: string) =>
      page.getByRole("listitem").filter({
        has: page.getByRole("button", { exact: true, name: title }),
      });
    const dialog = page.getByRole("dialog");
    const edit = (title: string) =>
      page.getByRole("button", { exact: true, name: title }).click();
    const done = page.getByRole("region", { name: "Done" });

    await page.getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Tasks" }).click();
    await expect(page).toHaveURL(/\/app\/tasks$/);
    const field = page.getByRole("textbox", { name: "Add a task" });
    await field.fill("Call Ada");
    await page.getByRole("combobox", { exact: true, name: "Person" }).click();
    await page.getByRole("option", { name: "Ada Lovelace" }).click();
    await page.getByRole("button", { exact: true, name: "Due" }).click();
    await page.getByRole("button", { exact: true, name: "Tomorrow" }).click();
    await expect(field).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row("Call Ada").getByRole("link", { name: "Ada Lovelace" }))
      .toBeVisible();
    await expect(field).toBeFocused();
    await page.keyboard.type("Review notes");
    await page.keyboard.press("Enter");
    await expect(row("Review notes")).toBeVisible();

    await edit("Review notes");
    await dialog.getByLabel("What needs doing?").fill("Review shared notes");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(row("Review shared notes")).toBeVisible();
    await expectAccessible(page);

    // A finished task can still be changed, and stays finished.
    await row("Call Ada").getByRole("checkbox").check();
    await page.reload();
    await expect(row("Review shared notes")).toBeVisible();
    await expect(row("Call Ada")).toHaveCount(0);
    await page.getByRole("button", { name: "Show done" }).click();
    await expect(done.getByRole("button", { name: "Call Ada" })).toBeVisible();
    await edit("Call Ada");
    await dialog.getByLabel("What needs doing?").fill("Call Ada back");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(row("Call Ada back").getByRole("checkbox")).toBeChecked();
    const { items: [finished] } = await (await api.get(
      `${origin}/api/v1/tasks?status=completed`,
    )).json() as { items: { id: string; title: string }[] };
    expect(finished?.title).toBe("Call Ada back");
    const repeated = await api.put(
      `${origin}/api/v1/tasks/${finished!.id}/completion`,
      { data: { completed: true }, headers: { origin } },
    );
    expect(repeated.status()).toBe(200);
    expect(await repeated.json()).toMatchObject({ status: "unchanged" });
    await row("Call Ada back").getByRole("checkbox").uncheck();

    await page.reload();
    await edit("Call Ada back");
    await dialog.getByRole("button", { name: "Won’t do" }).click();
    await expect(row("Call Ada back").getByRole("checkbox")).toBeChecked();
    await page.reload();
    await expect(row("Review shared notes")).toBeVisible();
    await expect(row("Call Ada back")).toHaveCount(0);
    await page.getByRole("button", { name: "Show done" }).click();
    await expect(done.getByRole("button", { name: "Call Ada back" }))
      .toBeVisible();
    await edit("Call Ada back");
    await dialog.getByRole("button", { name: "Open again" }).click();
    await expect(row("Call Ada back").getByRole("checkbox")).not.toBeChecked();

    // While Ada is archived, what is for them can only be read.
    const bulk = async (action: "archive" | "restore") =>
      expect(
        (await api.post(`${origin}/api/v1/people/bulk`, {
          data: { action, personIds: [ada] },
          headers: { origin },
        })).status(),
      ).toBe(200);
    await bulk("archive");
    await page.reload();
    await expect(row("Call Ada back").getByRole("checkbox")).toBeDisabled();
    await edit("Call Ada back");
    await expect(dialog.getByRole("link", { name: "Ada Lovelace" }))
      .toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save" })).toHaveCount(0);
    await bulk("restore");

    await page.goto("/app");
    await expect(page.getByText("Call Ada back")).toBeVisible();
    await expect(page.getByText("Review shared notes")).toHaveCount(0);

    await page.goto("/app/tasks");
    await edit("Review shared notes");
    await dialog.getByRole("button", { name: "Delete task" }).click();
    await answerQuestion(page, "Delete task");
    await expect(row("Review shared notes")).toHaveCount(0);
    await page.reload();
    await expect(row("Call Ada back")).toBeVisible();
    await expect(row("Review shared notes")).toHaveCount(0);

    await page.goto(`/app/people/${ada}`);
    await expect(page.getByText("Call Ada back")).toBeVisible();
  },
);
