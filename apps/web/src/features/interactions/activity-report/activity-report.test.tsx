// @vitest-environment happy-dom

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiAnswer,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import {
  ids,
  preferences,
  workspaceSession,
} from "../../../testing/fixtures.ts";
import { adoptMount, drawShell } from "../../../testing/render.tsx";
import { addRequest } from "../../add/openers.ts";
import { CONTACT_CHANGED_EVENT } from "../../add/events.ts";
import { mountActivityReport } from "./activity-report.tsx";

const REPORT = "GET /api/v1/people/:personId/activity-report";
const PAGE = `/app/people/${ids.person}/activity-report`;
const john = { id: ids.person, name: "John Doe" };
const jane = { id: "00000000-0000-4000-8000-000000000301", name: "Jane Doe" };

const id = (last: number) =>
  `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;
const met = (last: number, happenedAt: string, summary: string, more = {}) => ({
  emotions: [],
  happenedAt,
  id: id(last),
  kind: "activity",
  participants: [john],
  summary,
  ...more,
});
const note = (last: number, createdAt: string, body: string) => ({
  body,
  createdAt,
  id: id(last),
  isFavorited: false,
  kind: "note",
  participants: [john],
});
const report = (items: readonly unknown[], more = {}) =>
  jsonResponse({ items, person: john, status: "ready", ...more });

const DINNER = met(1, "2021-12-18T18:30:00Z", "Dinner", {
  activityType: "Evening out",
  description: "Jane tried a new recipe.",
  emotions: [{ id: id(90), name: "Happy" }],
  participants: [john, jane],
});
const RUN = met(2, "2021-12-04T07:00:00Z", "Morning run");
const CABIN = note(3, "2021-10-01T10:00:00Z", "Cabin dates\nIn February.");

/** Opens the report at `address`, with the frame the page draws. */
async function open(
  answers: ApiAnswer | readonly ApiAnswer[],
  address = PAGE,
) {
  history.replaceState({}, "", address);
  drawShell(
    `<main><div data-activity-report><h1>What you did</h1></div></main>`,
  );
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession({
      preferences: preferences({
        effectiveTimezone: "Europe/Berlin",
        locale: "en-GB",
      }),
    })),
    [REPORT]: answers as ApiAnswer,
  });
  await act(async () => {
    adoptMount(mountActivityReport());
    await Promise.resolve();
  });
  const titles = () =>
    screen.getAllByRole("listitem").map((row) =>
      row.querySelector("b")?.textContent
    );
  return {
    /** The searches the report was read with. */
    asked: () =>
      api.requests().filter(({ url }) =>
        url.pathname === PAGE.replace(
          "/app/",
          "/api/v1/",
        )
      ).map(({ url }) => Object.fromEntries(url.searchParams)),
    titles,
    user: userEvent.setup(),
  };
}

/** What the Add dialog sends once a contact is saved. */
function save(record: unknown): boolean {
  const event = new CustomEvent(CONTACT_CHANGED_EVENT, {
    cancelable: true,
    detail: record,
  });
  act(() => void globalThis.dispatchEvent(event));
  return event.defaultPrevented;
}

afterEach(() => history.replaceState({}, "", "/"));

describe("INTERACTION-001 activity report", () => {
  it("lists what was done with somebody by month, with who else was there", async () => {
    await open(report([DINNER, RUN, CABIN]));
    expect(
      (await screen.findAllByRole("heading", { level: 2 }))
        .map(({ textContent }) => textContent),
    ).toEqual(["December 2021", "October 2021"]);
    expect(screen.getByRole("heading", { level: 1 }).textContent)
      .toBe("What you did with John");
    expect(screen.getByRole("link", { name: "John Doe" }).getAttribute("href"))
      .toBe(`/app/people/${john.id}`);
    const [dinner, run, cabin] = screen.getAllByRole("listitem");
    expect(dinner!.textContent).toContain("Jane tried a new recipe.");
    expect(dinner!.textContent).toMatch(/with Jane Doe · evening out · happy/);
    expect(
      within(dinner!).getByRole("link", { name: "Jane Doe" })
        .getAttribute("href"),
    ).toBe(`/app/people/${jane.id}`);
    expect(within(run!).queryByRole("link")).toBeNull();
    expect(cabin!.textContent).toContain("In February.");
    await expectNoAxeViolations();
  });

  it("asks for the year in the address, and keeps the one that is chosen there", async () => {
    const { asked, titles, user } = await open(
      [report([DINNER]), report([RUN]), report([DINNER, RUN])],
      `${PAGE}?year=2021`,
    );
    const year = await screen.findByRole<HTMLSelectElement>("combobox", {
      name: "Year",
    });
    expect(year.value).toBe("2021");
    await waitFor(() => expect(titles()).toEqual(["Dinner"]));
    await user.selectOptions(year, "2020");
    await waitFor(() => expect(titles()).toEqual(["Morning run"]));
    expect(location.search).toBe("?year=2020");
    await user.selectOptions(year, "All years");
    await waitFor(() => expect(titles()).toEqual(["Dinner", "Morning run"]));
    expect(location.search).toBe("");
    expect(asked()).toEqual([
      { limit: "20", year: "2021" },
      { limit: "20", year: "2020" },
      { limit: "20" },
    ]);
  });

  it("drops the answer about a year that is no longer chosen", async () => {
    const late = deferred<Response>();
    const { titles, user } = await open([late.promise, report([RUN])]);
    await user.selectOptions(screen.getByRole("combobox"), "2020");
    await waitFor(() => expect(titles()).toEqual(["Morning run"]));
    await act(async () => {
      late.resolve(report([DINNER]));
      await late.promise;
    });
    expect(titles()).toEqual(["Morning run"]);
  });

  it("shows earlier ones below, and asks again when they did not load", async () => {
    const { asked, titles, user } = await open([
      report([DINNER], { nextCursor: "after-dinner" }),
      problemResponse(503),
      report([DINNER, RUN]),
    ]);
    await user.click(
      await screen.findByRole("button", { name: "Show earlier" }),
    );
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(titles()).toEqual(["Dinner", "Morning run"]));
    expect(screen.queryByRole("button", { name: "Show earlier" })).toBeNull();
    expect(asked().slice(1)).toEqual([
      { cursor: "after-dinner", limit: "20" },
      { cursor: "after-dinner", limit: "20" },
    ]);
  });

  it("puts a meeting that was just logged in its place", async () => {
    const { asked, titles } = await open(report([DINNER, CABIN]));
    const log = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Log contact",
    });
    await waitFor(() => expect(log.disabled).toBe(false));
    expect(addRequest(log)).toMatchObject({ form: "contact", person: john });
    expect(save(RUN)).toBe(true);
    expect(titles()).toEqual(["Dinner", "Morning run", "Cabin dates"]);
    expect(asked()).toHaveLength(1);
  });

  it("leaves what it does not show to the page's own message", async () => {
    const { titles } = await open(
      report([DINNER], { nextCursor: "after-dinner" }),
      `${PAGE}?year=2021`,
    );
    await waitFor(() => expect(titles()).toEqual(["Dinner"]));
    for (
      const elsewhere of [
        // Somebody else's, another year's, one that comes with the next page,
        // and a call, which the report does not list.
        { ...RUN, happenedAt: "2021-12-30T07:00:00Z", participants: [jane] },
        { ...RUN, happenedAt: "2022-01-02T07:00:00Z" },
        RUN,
        {
          calledAt: "2021-12-30T07:00:00Z",
          contactWasCaller: false,
          emotions: [],
          id: id(9),
          kind: "call",
          person: john,
        },
        undefined,
      ]
    ) expect(save(elsewhere)).toBe(false);
    expect(titles()).toEqual(["Dinner"]);
  });

  it("offers nothing to log about somebody who is archived", async () => {
    await open(report([], { status: "archived" }), `${PAGE}?year=2019`);
    expect(await screen.findByText("Nothing in 2019.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Log contact" })).toBeNull();
  });

  it("loads again after a failure, and says when nobody is there", async () => {
    const { user } = await open([
      unreachable,
      problemResponse(404, { code: "person_not_found" }),
    ]);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(
      (await screen.findByRole("link", { name: "All people" }))
        .getAttribute("href"),
    ).toBe("/app/people");
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
