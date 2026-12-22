// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { jsonResponse, problemResponse } from "../../testing/api.ts";
import { ids, revision } from "../../testing/fixtures.ts";
import {
  dated,
  fact,
  facts,
  openPerson,
  PATH,
  personReady,
  ready,
} from "./person.test-helper.tsx";

const later = "2026-08-15T09:00:00.000000Z";
const uuid = (last: number) =>
  `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;

it("archives somebody, and Undo brings them back as they are by then", async () => {
  let archived = false;
  const move = (to: boolean, status: string) => () => {
    archived = to;
    return jsonResponse({
      person: { id: ids.person, updatedAt: later },
      status,
    });
  };
  const page = await openPerson({
    answer: () => personReady({ archived }),
    routes: {
      [`POST ${PATH}/archive`]: move(true, "archived"),
      [`POST ${PATH}/restore`]: move(false, "restored"),
    },
  });
  await page.choose("More", "Archive");
  await page.user.click(await screen.findByRole("button", { name: "Undo" }));
  await screen.findByRole("button", { name: "Log contact" });
  expect(page.sent(`POST ${PATH}/archive`)).toEqual([
    { expectedUpdatedAt: revision },
  ]);
  expect(page.sent(`POST ${PATH}/restore`)).toEqual([
    { expectedUpdatedAt: later },
  ]);
  // The message went with its button; what it was about has the focus.
  await waitFor(() =>
    expect(document.activeElement)
      .toBe(screen.getByRole("heading", { level: 1 }))
  );
});

it("stars somebody at once, and takes it back when it was not saved", async () => {
  let isStarred = false;
  const page = await openPerson({
    answer: () => personReady({ person: { isStarred } }),
    routes: {
      [`PUT ${PATH}/star`]: () => {
        isStarred = true;
        return jsonResponse({ isStarred, status: "starred" });
      },
      [`DELETE ${PATH}/star`]: problemResponse(403, {
        detail: "You can’t change this.",
      }),
    },
  });
  const star = screen.getByRole("button", { name: "Star" });
  const isOn = () => star.getAttribute("aria-pressed");
  await page.user.click(star);
  await waitFor(() => expect(isOn()).toBe("true"));
  await page.user.click(star);
  await screen.findByText("You can’t change this.");
  await waitFor(() => expect(isOn()).toBe("true"));
});

it("calls and writes to what comes first, and names who has died", async () => {
  const [phone, mail] = [uuid(1), uuid(2)];
  const way = (id: string, typeId: string, value: string) =>
    fact("contact-methods", id, {
      isPrimary: false,
      labelIds: [],
      typeId,
      value,
    });
  const answer = personReady({
    person: { isDeceased: true, isPartial: true },
    rail: {
      "contact-methods": {
        status: "ready",
        value: {
          ...facts(
            way(uuid(11), mail, "ada@example.test"),
            way(uuid(12), phone, "+44 20 7946 0000"),
          ).value,
          options: [
            { id: phone, kind: "contact-type", name: "Mobile" },
            { id: mail, kind: "contact-type", name: "Email" },
          ],
        },
      },
      "important-dates": ready({
        dates: [dated(uuid(3), "deceased", { precision: "year", year: 1852 })],
        status: "ready",
      }),
    },
  });
  await openPerson({ answer: () => answer });
  const href = (name: RegExp) =>
    screen.getByRole("link", { name }).getAttribute("href");
  expect(href(/^Call/u)).toMatch(/^tel:\+442079460000$/u);
  expect(href(/^Write to/u)).toBe("mailto:ada@example.test");
  expect(screen.getByText("Died 1852")).toBeTruthy();
  expect(screen.getByText("Full name not known")).toBeTruthy();
});

it("shows the history of changes only to who may read it", async () => {
  const page = await openPerson({ role: "member" });
  await page.user.click(screen.getByRole("button", { name: "More" }));
  await screen.findByRole("menuitem", { name: "Report by year" });
  expect(screen.queryByRole("menuitem", { name: "History of changes" }))
    .toBeNull();
});
