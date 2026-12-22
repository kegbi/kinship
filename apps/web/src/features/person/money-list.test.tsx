// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type {
  Debt,
  DebtSettlement,
  Gift,
  RecurringDebt,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  unreachable,
} from "../../testing/api.ts";
import { ids, personIdentity, revision } from "../../testing/fixtures.ts";
import { openPerson, PATH, personReady } from "./person.test-helper.tsx";

const DEBT = "00000000-0000-4000-8000-000000000701";
const RULE = "00000000-0000-4000-8000-000000000702";
const FILE = "00000000-0000-4000-8000-000000000703";
const GIFT = "00000000-0000-4000-8000-000000000704";
const GRACE = "00000000-0000-4000-8000-000000000101";
const DEBTS = `${PATH}/debts`;
const RULES = `${PATH}/recurring-debts`;
const saved = jsonResponse({ status: "saved" });
const created = jsonResponse({ charged: 0, status: "created" }, 201);

const tickets: Debt = {
  amount: "20.0000",
  createdAt: revision,
  currencyCode: "USD",
  direction: "they_owe",
  id: DEBT,
  personId: ids.person,
  reason: "Concert tickets",
  status: "open",
  updatedAt: revision,
};
const telescope: Gift = {
  createdAt: revision,
  id: GIFT,
  name: "A telescope",
  personId: ids.person,
  status: "given",
  updatedAt: revision,
};
const rent: RecurringDebt = {
  active: true,
  amount: "350.0000",
  createdAt: revision,
  currencyCode: "USD",
  dayOfMonth: 1,
  direction: "i_owe",
  id: RULE,
  intervalMonths: 1,
  nextOccurrenceOn: "2027-01-01",
  personId: ids.person,
  reason: "Rent",
  startsOn: "2026-10-01",
  updatedAt: revision,
};

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-21T16:05:00Z"),
    toFake: ["Date"],
  });
  onTestFinished(() => void vi.useRealTimers());
});

/** The page with whatever `known` holds at each read. */
function open(
  known: {
    archived?: boolean;
    debts?: readonly Debt[];
    gifts?: readonly Gift[];
    rules?: readonly RecurringDebt[];
    settlements?: readonly DebtSettlement[];
  },
  routes: ApiRoutes = {},
) {
  const { archived = false } = known;
  return openPerson({
    answer: () =>
      personReady({
        archived,
        summary: { recordCounts: { debts: 1, files: 0, gifts: 0 } },
      }),
    routes: {
      [`GET ${DEBTS}/${DEBT}/settlements`]: () =>
        jsonResponse({ settlements: known.settlements ?? [], status: "ready" }),
      [`GET ${PATH}/files`]: jsonResponse({ files: [], status: "ready" }),
      [`GET ${PATH}/gifts`]: () =>
        jsonResponse({
          debts: known.debts ?? [],
          defaultCurrencyCode: "USD",
          gifts: known.gifts ?? [],
          recurringDebts: known.rules ?? [],
          status: "ready",
          supportedCurrencyCodes: ["EUR", "USD"],
        }),
      ...routes,
    },
  });
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const field = (name: string) => screen.findByRole("textbox", { name });
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const says = (words: RegExp) =>
  waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(words));
const landsOnHeading = () =>
  waitFor(() =>
    expect(document.activeElement?.textContent).toBe("Gifts and money")
  );

it("adds a gift once, however often its answer is lost", async () => {
  const page = await open({}, {
    [`POST ${PATH}/gifts`]: [unreachable, created],
  });
  await page.user.click(button("Gift"));
  await page.fill(await field("What is it?"), "A telescope");
  await page.user.click(button("Planned"));
  await page.fill(await field("What it costs"), "about 90");
  await page.user.click(button("Save"));
  await says(/as a number/u);
  await page.fill(await field("What it costs"), "1,200");
  await page.user.click(button("Save"));
  await says(/won’t be saved twice/u);
  await page.user.click(button("Save"));
  await isClosed();
  const [first, second] = page.sent(`POST ${PATH}/gifts`);
  expect(second).toEqual(first);
  expect(first).toEqual({
    amount: "1200",
    currencyCode: "USD",
    name: "A telescope",
    requestId: expect.any(String),
    status: "planned",
  });
});

it("says who a gift is for, also when they are no relative, and when", async () => {
  const gift = {
    ...telescope,
    eventAt: "2024-05-12T12:00:00.000000Z",
    recipientPersonId: GRACE,
  };
  const person = personIdentity({
    familyName: "Hopper",
    givenName: "Grace",
    id: GRACE,
  });
  const page = await open({ gifts: [gift] }, {
    [`GET /api/v1/people/${GRACE}/identity`]: jsonResponse({
      person,
      status: "ready",
    }),
  });
  await screen.findByText(/^for Grace Hopper, .*2024$/u);
  await page.choose("More for A telescope", "Edit");
  await screen.findByRole("button", { name: "Remove Grace Hopper" });
});

it("settles with a photo only once the photo has passed the check", async () => {
  const known = { debts: [tickets] };
  const photo = (name: string) => new File([name], name, { type: "image/png" });
  const kept = (status: string) =>
    jsonResponse({ file: { fileId: FILE, status }, status: "created" }, 201);
  const page = await open(known, {
    [`POST ${PATH}/files`]: [kept("quarantined"), kept("available")],
    [`PATCH ${DEBTS}/${DEBT}/status`]: () => {
      known.debts = [{ ...tickets, status: "settled" }];
      return saved;
    },
  });
  await page.choose("More for Concert tickets", "Settle");
  await page.fill(await field("How it was settled"), "In cash");
  const input = screen.getByLabelText("Photo of a receipt");
  await page.user.upload(input, photo("bad.png"));
  await page.user.click(button("Settle"));
  await says(/isn’t settled yet/u);
  await page.user.upload(input, photo("receipt.png"));
  await page.user.click(button("Settle"));
  await isClosed();
  await landsOnHeading();
  expect(page.sent(`PATCH ${DEBTS}/${DEBT}/status`)).toEqual([{
    expectedUpdatedAt: revision,
    settlementPhotoFileId: FILE,
    settlementReason: "In cash",
    status: "settled",
  }]);
});

it("can still read all of it on the page of somebody archived", async () => {
  const page = await open({
    archived: true,
    debts: [{ ...tickets, status: "settled" }],
    gifts: [{ ...telescope, comment: "For the garden\nIt was a surprise" }],
    settlements: [{
      id: FILE,
      photoAvailable: false,
      photoFilename: "receipt.png",
      reason: "In cash",
      settledAt: "2025-01-09T18:00:00.000000Z",
    }],
  });
  screen.getByText(/It was a surprise/u);
  await page.user.click(button("Show 1 settled or archived"));
  expect(document.activeElement).toBe(button("More for Concert tickets"));
  await page.choose("More for Concert tickets", "Details");
  const dialog = await screen.findByRole("dialog");
  within(dialog).getByText(/^Settled .*2025$/u);
  within(dialog).getByText("In cash");
  within(dialog).getByText(/receipt\.png.*isn’t here any more/u);
  expect(within(dialog).queryByRole("textbox")).toBeNull();
  expect(within(dialog).queryByRole("button", { name: "Delete" })).toBeNull();
  await page.user.click(button("Done"));
  await isClosed();
});

it("adds money that is owed again and again", async () => {
  const page = await open({}, { [`POST ${RULES}`]: created });
  await page.user.click(button("Money"));
  await page.fill(await field("How much"), "350");
  await page.fill(await field("What for"), "Rent");
  await page.user.click(button("You owe Ada"));
  await page.user.click(button("Again and again"));
  await page.fill(await field("On which day of the month"), "31");
  const until = screen.getByLabelText("Until, if it ends");
  await page.fill(until, "2026-12-01");
  await page.user.click(button("Save"));
  await says(/ends before it starts/u);
  await page.fill(until, "2027-12-31");
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`POST ${RULES}`)).toEqual([{
    amount: "350",
    currencyCode: "USD",
    dayOfMonth: 31,
    direction: "i_owe",
    endsOn: "2027-12-31",
    intervalMonths: 1,
    reason: "Rent",
    requestId: expect.any(String),
    startsOn: "2026-12-21",
  }]);
});

it("pauses what is owed regularly without dropping what was typed", async () => {
  const page = await open({ rules: [rent] }, {
    [`PATCH ${RULES}/${RULE}`]: saved,
  });
  await page.choose(/^More for Rent, every month/u, "Edit");
  await page.fill(await field("How much"), "375.50");
  await page.user.click(button("Pause it"));
  await isClosed();
  expect(page.sent(`PATCH ${RULES}/${RULE}`)).toEqual([
    expect.objectContaining({
      active: false,
      amount: "375.50",
      expectedUpdatedAt: revision,
    }),
  ]);
});

it("asks before a debt or a gift goes where there is no way back from", async () => {
  const known = { debts: [tickets], gifts: [telescope] };
  const page = await open(known, {
    [`PATCH ${DEBTS}/${DEBT}/status`]: () => {
      known.debts = [{ ...tickets, status: "cancelled" }];
      return saved;
    },
    [`PATCH ${PATH}/gifts/${GIFT}/status`]: () => {
      known.gifts = [{ ...telescope, status: "archived" }];
      return saved;
    },
  });
  await page.choose("More for Concert tickets", "No longer owed");
  await screen.findByRole("alertdialog");
  expect(page.sent(`PATCH ${DEBTS}/${DEBT}/status`)).toEqual([]);
  await page.user.click(button("No longer owed"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await landsOnHeading();
  await page.choose("More for A telescope", "Archive");
  await screen.findByRole("alertdialog");
  expect(page.sent(`PATCH ${PATH}/gifts/${GIFT}/status`)).toEqual([]);
  await page.user.click(button("Archive gift"));
  await screen.findByText("Nothing is open between you.");
});

it("says why a debt could not be opened again, and then moves on", async () => {
  const known: { debts: readonly Debt[] } = {
    debts: [{ ...tickets, status: "settled" }],
  };
  const page = await open(known, {
    [`PATCH ${DEBTS}/${DEBT}/status`]: [
      problemResponse(409, { detail: "Somebody changed this debt." }),
      () => {
        known.debts = [tickets];
        return saved;
      },
    ],
  });
  await page.user.click(button("Show 1 settled or archived"));
  await page.choose("More for Concert tickets", "Open again");
  await waitFor(() =>
    expect(document.querySelector("#app-toasts")!.textContent)
      .toContain("changed this debt")
  );
  await page.choose("More for Concert tickets", "Open again");
  await screen.findByText("Ada owes");
});
