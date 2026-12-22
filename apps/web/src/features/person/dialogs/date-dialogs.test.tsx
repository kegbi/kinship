// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { ImportantDate } from "../../../../../../packages/contracts/generated/auth-client.ts";
import {
  type ApiRoutes,
  jsonResponse,
  unreachable,
} from "../../../testing/api.ts";
import { revision } from "../../../testing/fixtures.ts";
import {
  dated,
  openPerson,
  PATH,
  PERSON,
  personReady,
  ready,
} from "../person.test-helper.tsx";

const DATE = "00000000-0000-4000-8000-000000000001";
const DATES = `${PATH}/dates`;
const saved = jsonResponse({ status: "created" }, 201);

const open = (
  routes: ApiRoutes,
  answer: () => readonly ImportantDate[] = () => [],
) =>
  openPerson({
    answer: () =>
      personReady({
        rail: {
          "important-dates": ready({ dates: answer(), status: "ready" }),
        },
      }),
    routes,
  });

const field = (name: string) => screen.findByRole("textbox", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const guess = () => screen.queryByRole("checkbox", { name: /guess$/u });
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

it("saves only as much of a birthday as is known", async () => {
  const page = await open({ [`POST ${DATES}`]: saved });
  await page.choose("Add a detail", "Birthday or another date");
  await page.fill(await field("Day"), "31");
  await page.user.selectOptions(
    screen.getByRole("combobox", { name: "Month" }),
    "February",
  );
  // There is nothing to guess about a year nobody wrote.
  expect(guess()).toBeNull();
  await page.user.click(button("Save"));
  expect((await screen.findByRole("alert")).textContent)
    .toMatch(/no such day/u);
  await page.fill(await field("Day"), "29");
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`POST ${DATES}`)).toEqual([{
    day: 29,
    isAgeBased: false,
    isYearApproximate: false,
    kind: "birthday",
    month: 2,
    precision: "month_day",
  }]);
});

it("changes a date to a year that is a guess, and offers no second birthday", async () => {
  const page = await open(
    { [`PATCH ${DATES}/${DATE}`]: jsonResponse({ status: "updated" }) },
    () => [
      dated(DATE, "birthday", { day: 10, month: 12, precision: "month_day" }),
    ],
  );
  await page.choose("Add a detail", "Birthday or another date");
  await field("Day");
  expect(screen.queryByRole("button", { name: "Birthday" })).toBeNull();
  await page.user.keyboard("{Escape}");
  await isClosed();
  await page.user.click(button(/December/u));
  await page.fill(await field("Year"), "1815");
  await page.user.click(guess()!);
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PATCH ${DATES}/${DATE}`)).toEqual([
    expect.objectContaining({
      day: 10,
      expectedUpdatedAt: revision,
      isYearApproximate: true,
      month: 12,
      precision: "full",
      year: 1815,
    }),
  ]);
});

it("does not say to press again when a new date may be saved already", async () => {
  const page = await open({ [`POST ${DATES}`]: unreachable });
  await page.choose("Add a detail", "Birthday or another date");
  await page.user.click(
    await screen.findByRole("button", { name: "Another date" }),
  );
  await page.fill(await field("Year"), "1835");
  await page.user.click(button("Save"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/^Write/u);
  await page.fill(await field("What day is it?"), "Wedding");
  await page.user.click(button("Save"));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent)
      .toMatch(/may be saved already/u)
  );
  // The page behind it shows whether it was.
  expect(page.api.calls().filter((call) => call.startsWith(`${PERSON}?`)))
    .toHaveLength(2);
});
