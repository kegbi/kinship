import { expect, test } from "./support/test.ts";
import { createPerson, registerVerified } from "./support/api.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { expectAccessible } from "./support/page-checks.ts";
import { answerQuestion } from "./support/questions.ts";
import { signIn } from "./support/sign-in.ts";

// Not the member's own zone, by which the journal tells its days.
test.use({ timezoneId: "Pacific/Auckland" });

test(
  "[JOURNAL-001] writes, rates, links, changes, and deletes journal entries",
  {
    annotation: [{ type: "flow", description: "JOURNAL-001" }, {
      type: "leaf",
      description: "APP-008A",
    }],
  },
  async ({ browserName, page, request }) => {
    page.setDefaultTimeout(10_000);
    const email = `journal-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Journal",
      lastName: "Keeper",
      workspaceName: "Journal circle",
    }, bareToken);
    await signIn(page, email);
    const api = page.request;
    const people = {
      Ada: await createPerson(api, { givenName: "Ada" }),
      Grace: await createPerson(api, { givenName: "Grace" }),
    };
    const logged = await api.post(`${origin}/api/v1/interactions`, {
      data: {
        happenedAt: "2026-08-22T12:00:00.000Z",
        kind: "activity",
        participantIds: Object.values(people),
        requestId: crypto.randomUUID(),
        summary: "Shared a walk",
      },
      headers: { origin },
    });
    expect(logged.status()).toBe(201);

    const day = (date: string) =>
      page.getByRole("listitem").filter({
        has: page.getByRole("heading", { name: date }),
      });
    const choose = async (entry: string, item: string) => {
      await page.getByRole("button", { exact: true, name: `More for ${entry}` })
        .click();
      await page.getByRole("menuitem", { exact: true, name: item }).click();
    };

    await page.getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Journal" }).click();
    await expect(page.locator("body"))
      .toHaveAttribute("data-page-id", "journal.index");

    await test.step("words and a rating about another day are one entry", async () => {
      await choose("this entry", "Another day");
      await page.getByLabel("When").fill("2026-08-23T18:30");
      await page.getByRole("textbox", { name: "Write about that day" })
        .fill("First snow\nWalked home the long way.");
      await page.getByRole("radio", { name: "Good" }).click();
      await page.getByRole("button", { name: "Save" }).click();

      const sunday = day("August 23");
      await expect(sunday.getByRole("link", { name: "First snow" }))
        .toBeVisible();
      await expect(sunday.getByText("Walked home the long way.")).toBeVisible();
      await expect(sunday.getByRole("img", { name: "Good" })).toBeVisible();
    });

    await test.step("both change where they stand", async () => {
      await choose("First snow", "Edit");
      const form = page.getByRole("form", { name: "Edit First snow" });
      await expect(form.getByLabel("When")).toHaveValue("2026-08-23T18:30");
      await form.getByRole("textbox", { name: "Entry" })
        .fill("All of it melted.");
      await form.getByRole("radio", { name: "Excellent" }).click();
      await form.getByRole("button", { name: "Save" }).click();
      await expect(form).toHaveCount(0);

      await page.reload();
      const sunday = day("August 23");
      await expect(sunday.getByText("All of it melted.")).toBeVisible();
      await expect(sunday.getByRole("img", { name: "Excellent" }))
        .toBeVisible();
      await expect(page.getByRole("listitem")).toHaveCount(1);
    });

    await test.step("something logged joins its own day, with who was there", async () => {
      await choose("this entry", "Link something you did");
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("What was it?").selectOption({ index: 1 });
      await dialog.getByRole("button", { name: "Link" }).click();
      for (const [name, id] of Object.entries(people)) {
        await expect(
          day("August 22").getByRole("link", { exact: true, name }),
        ).toHaveAttribute("href", `/app/people/${id}`);
      }
      await expectAccessible(page);
    });

    await test.step("each has a page of its own", async () => {
      const { items } = await (await api.get(`${origin}/api/v1/journal`))
        .json() as { items: { id: string; type: string }[] };
      const link = items.find(({ type }) => type === "activity")!;
      await page.goto(`/app/journal/${link.id}`);
      await expect(page.getByText(/^Shared a walk with/)).toBeVisible();
      for (const [name, id] of Object.entries(people)) {
        await expect(page.getByRole("link", { exact: true, name }))
          .toHaveAttribute("href", `/app/people/${id}`);
      }
      await page.getByRole("main").getByRole("link", { name: "Journal" })
        .click();

      await page.getByRole("link", { name: "First snow" }).click();
      await expect(page.locator("body"))
        .toHaveAttribute("data-page-id", "journal.item");
      await expect(page.getByText("All of it melted.")).toBeVisible();
      await expectAccessible(page);
    });

    await test.step("each goes when it is told to, and nothing else with it", async () => {
      await choose("First snow", "Delete");
      await answerQuestion(page, "Delete");
      await expect(page).toHaveURL(/\/app\/journal$/);
      await expect(day("August 22")).toBeVisible();
      await expect(page.getByRole("link", { name: "First snow" })).toHaveCount(
        0,
      );

      await choose("how Sunday, August 23 was", "Delete");
      await answerQuestion(page, "Delete");
      await expect(day("August 23")).toHaveCount(0);
      await choose("Shared a walk", "Remove from the journal");
      await answerQuestion(page, "Remove from the journal");
      await expect(page.getByRole("listitem")).toHaveCount(0);
      await page.reload();
      await expect(page.getByText("Nothing yet.")).toBeVisible();

      const walk = await api.get(
        `${origin}/api/v1/people/${people.Ada}/timeline`,
      );
      expect(await walk.text()).toContain("Shared a walk");
    });
  },
);
