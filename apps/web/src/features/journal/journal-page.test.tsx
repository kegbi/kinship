// @vitest-environment happy-dom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { JournalTimelineItem } from "../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  type ApiRequest,
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../testing/api.ts";
import { ids, preferences, workspaceSession } from "../../testing/fixtures.ts";
import {
  drawShell,
  mountSettled,
  renderIsland,
} from "../../testing/render.tsx";
import { memberOf } from "../../lib/member.ts";
import type { PostItem } from "./journal.ts";
import { JournalItemPage, mountJournal } from "./journal-page.tsx";
// The page loads these with the first press; no test should wait for that.
import "./entry-form.tsx";
import "./entry-menu.tsx";
import "./writing-menu.tsx";

const LIST = "GET /api/v1/journal";
const WRITE = "POST /api/v1/journal/posts";
const REWRITE = "PUT /api/v1/journal/posts/:id";
const RATE = "PUT /api/v1/journal/day-ratings";
const LINK = "POST /api/v1/journal/activities";
const ITEM = "GET /api/v1/journal/items/:id";
const DELETE = "DELETE /api/v1/journal/items/:id";

const post = (
  id: string,
  occurredAt: string,
  body: string,
  title?: string,
): JournalTimelineItem => ({
  id,
  occurredAt,
  post: {
    body,
    id,
    ...(title && { title }),
    updatedAt: "2026-08-20T08:00:00Z",
  },
  type: "post",
});
const rating = (
  id: string,
  ratedOn: string,
  value: number,
  comment?: string,
): JournalTimelineItem => ({
  dayRating: { ...(comment && { comment }), id, ratedOn, rating: value },
  id,
  occurredAt: `${ratedOn}T00:00:00Z`,
  type: "day-rating",
});
const dinner: JournalTimelineItem = {
  activity: {
    id: "dinner-activity",
    participants: [
      { id: ids.person, name: "John Doe" },
      { id: "jane", name: "Jane Doe" },
    ],
    summary: "Dinner at their place",
  },
  id: "dinner",
  occurredAt: "2026-08-16T18:00:00Z",
  type: "activity",
};
const snow = post(
  "snow",
  "2026-08-16T20:00:00Z",
  "Walked home the long way.\n\nIt was quiet.",
  "First snow",
);

const page = (
  items: readonly JournalTimelineItem[],
  more: Record<string, unknown> = {},
) => jsonResponse({ activities: [], items, status: "ready", ...more });
const deleted = jsonResponse({ itemType: "post", status: "deleted" });
/** Answers words and ratings as the server saves them. */
const writes = ({ body, params }: ApiRequest) => {
  const { requestId: _key, ...fields } = body as Record<string, string>;
  return jsonResponse({
    post: {
      id: params.id ?? "new",
      updatedAt: "2026-08-20T12:00:00Z",
      ...fields,
    },
    status: "created",
  });
};
const rates = ({ body }: ApiRequest) =>
  jsonResponse({
    rating: {
      id: "rated",
      updatedAt: "2026-08-20T12:00:00Z",
      ...body as Record<string, unknown>,
    },
    status: "created",
  });

const user = userEvent.setup();

async function open(routes: ApiRoutes, path = "/app/journal") {
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    ...routes,
  });
  globalThis.history.replaceState(null, "", path);
  drawShell(
    `<main id="main-content" tabindex="-1"><div data-journal="${
      path === "/app/journal" ? "" : "entry"
    }"></div></main>`,
  );
  await mountSettled(mountJournal);
  return {
    ...api,
    /** What was asked for besides reading, as "METHOD last-segment". */
    sent: () =>
      api.requests().filter(({ method }) => method !== "GET").map((
        { body, method, url },
      ) => [`${method} ${url.pathname.split("/").at(-1)}`, body]),
  };
}

const days = () =>
  screen.getAllByRole("listitem").map((day) =>
    within(day).getByRole("heading", { level: 2 }).textContent
  );
const under = (day: string) =>
  within(
    screen.getAllByRole("listitem").find((row) =>
      row.textContent!.includes(day)
    )!,
  );
const field = (name: string) =>
  screen.getByRole<HTMLTextAreaElement>("textbox", { name });
const press = async (name: string) =>
  user.click(await screen.findByRole("button", { name }));
/** Chooses from the three dots of the entry called `entry`. */
const choose = async (entry: string, item: string) => {
  await press(`More for ${entry}`);
  await user.click(await screen.findByRole("menuitem", { name: item }));
};
/** Opens the form that changes the entry called `entry`. */
const edit = async (entry: string) => {
  await choose(entry, "Edit");
  return within(await screen.findByRole("form", { name: `Edit ${entry}` }));
};
/** Answers the question that is asked before something goes. */
const confirm = async (name: string) =>
  user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name,
    }),
  );
const text = () => document.querySelector("main")!.textContent!;

describe("the Journal", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date("2026-08-20T12:00:00Z"),
      toFake: ["Date"],
    });
    onTestFinished(() => void vi.useRealTimers());
  });

  it("reads as days, each with its words, its rating, and what was linked", async () => {
    await open({
      [LIST]: page([
        post("early", "2026-08-20T07:00:00Z", "Coffee before anyone was up."),
        snow,
        dinner,
        rating("five", "2026-08-16", 5),
        rating("two", "2026-08-13", 2, "Long day, short temper."),
      ]),
    });

    expect(days()).toEqual([
      "Today August 20",
      "Sunday August 16",
      "Thursday August 13",
    ]);
    const sunday = under("August 16");
    expect(sunday.getByRole("link", { name: "First snow" }))
      .toHaveProperty("pathname", "/app/journal/snow");
    expect(sunday.getByRole("img", { name: "Excellent, 5 of 5" })).toBeTruthy();
    expect(sunday.getByText("Walked home the long way.")).toBeTruthy();
    expect(sunday.getByText("It was quiet.")).toBeTruthy();
    expect(sunday.getByText(/^Dinner at their place/).textContent)
      .toBe("Dinner at their place with John Doe and Jane Doe");
    expect(sunday.getByRole("link", { name: "John Doe" }))
      .toHaveProperty("pathname", `/app/people/${ids.person}`);
    expect(under("August 13").getByText("Long day, short temper."))
      .toBeTruthy();
    await expectNoAxeViolations(document.body);
  });

  it("saves what was written with how the day was, as one entry", async () => {
    const { sent } = await open({
      [LIST]: page([]),
      [RATE]: rates,
      [WRITE]: writes,
    });
    expect(screen.queryAllByRole("listitem")).toEqual([]);

    await user.type(
      field("Write about today"),
      "First snow\nThe long way home.",
    );
    await user.click(screen.getByRole("radio", { name: "Good" }));
    await press("Save");

    const today = under("Today");
    expect(await today.findByRole("link", { name: "First snow" })).toBeTruthy();
    expect(today.getByText("The long way home.")).toBeTruthy();
    expect(today.getByRole("img", { name: "Good, 4 of 5" })).toBeTruthy();
    expect(field("Write about today").value).toBe("");
    expect(sent()).toEqual([
      ["PUT day-ratings", { ratedOn: "2026-08-20", rating: 4 }],
      ["POST posts", {
        body: "The long way home.",
        occurredAt: "2026-08-20T12:00:00.000Z",
        requestId: expect.any(String),
        title: "First snow",
      }],
    ]);
  });

  it("keeps what was said about a day when only its rating changes", async () => {
    const { sent } = await open({
      [LIST]: page([rating("today", "2026-08-20", 2, "Long day")]),
      [RATE]: rates,
    });
    // The question shows what the day already has.
    expect(screen.getByRole("radio", { name: "Difficult" }))
      .toHaveProperty("checked", true);

    await user.click(screen.getByRole("radio", { name: "Excellent" }));
    await press("Save");

    await under("Long day").findByRole("img", { name: "Excellent, 5 of 5" });
    expect(sent()).toEqual([
      ["PUT day-ratings", {
        comment: "Long day",
        ratedOn: "2026-08-20",
        rating: 5,
      }],
    ]);
  });

  it("asks for something when there is nothing to save", async () => {
    const { sent } = await open({ [LIST]: page([]) });
    await press("Save");
    expect(screen.getByRole("alert").textContent)
      .toBe("Write something, or say how it was.");
    expect(document.activeElement).toBe(field("Write about today"));
    expect(sent()).toEqual([]);
  });

  it("keeps the words when saving fails, and saves them once", async () => {
    const { sent } = await open({
      [LIST]: page([]),
      [WRITE]: [problemResponse(503), writes],
    });
    await user.type(field("Write about today"), "Coffee");
    await press("Save");

    await screen.findByRole("alert");
    expect(field("Write about today").value).toBe("Coffee");
    await press("Try again");

    expect(await under("Today").findByText("Coffee")).toBeTruthy();
    const [first, second] = sent();
    expect(first).toEqual(second);
  });

  it("writes about another day, by the member’s own clock", async () => {
    const { sent } = await open({
      "GET /api/v1/session": jsonResponse(workspaceSession({
        preferences: preferences({ effectiveTimezone: "Europe/Berlin" }),
      })),
      [LIST]: page([]),
      [WRITE]: writes,
    });
    await choose("this entry", "Another day");
    const when = screen.getByLabelText<HTMLInputElement>("When");
    expect(when.value).toBe("2026-08-19T14:00");
    expect(document.activeElement).toBe(when);
    fireEvent.change(when, { target: { value: "2026-08-16T00:30" } });
    await user.type(field("Write about that day"), "The night train");
    await press("Save");

    expect(await under("Sunday").findByText("The night train")).toBeTruthy();
    expect(sent()).toMatchObject([
      ["POST posts", { occurredAt: "2026-08-15T22:30:00.000Z" }],
    ]);
    // The next words are about today again.
    expect(field("Write about today").value).toBe("");
  });

  it("asks how an older day was only once it has read that far", async () => {
    await open({ [LIST]: page([snow], { nextCursor: "before" }) });
    await choose("this entry", "Another day");
    expect(screen.getByRole("radiogroup", { name: "How was it?" }))
      .toBeTruthy();
    fireEvent.change(screen.getByLabelText("When"), {
      target: { value: "2026-08-01T10:00" },
    });
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("links something that was logged, and takes the link away again", async () => {
    const { sent } = await open({
      [LIST]: page([], {
        activities: [{
          happenedAt: "2026-08-16T18:00:00Z",
          id: "dinner-activity",
          summary: "Dinner at their place",
        }],
      }),
      [LINK]: jsonResponse({
        activityId: "dinner-activity",
        id: "dinner",
        occurredAt: "2026-08-16T18:00:00Z",
        status: "created",
      }),
      [ITEM]: jsonResponse({ item: dinner, status: "ready" }),
      [DELETE]: deleted,
    });
    await choose("this entry", "Link something you did");
    const dialog = within(await screen.findByRole("dialog"));
    await user.selectOptions(
      dialog.getByRole("combobox", { name: "What was it?" }),
      "dinner-activity",
    );
    await user.click(dialog.getByRole("button", { name: "Link" }));

    expect(await under("Sunday").findByRole("link", { name: "Jane Doe" }))
      .toBeTruthy();
    // Nothing is left to link.
    await press("More for this entry");
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    await user.keyboard("{Escape}");

    await choose("Dinner at their place", "Remove from the journal");
    await confirm("Remove from the journal");
    await waitFor(() => expect(screen.queryByRole("listitem")).toBeNull());
    expect(sent()).toEqual([
      ["POST activities", { activityId: "dinner-activity" }],
      ["DELETE dinner", undefined],
    ]);
  });

  it("changes an entry where it stands", async () => {
    const { sent } = await open({
      [LIST]: page([snow, rating("five", "2026-08-16", 5)]),
      [DELETE]: deleted,
      [RATE]: rates,
      [REWRITE]: writes,
    });
    const form = await edit("First snow");
    expect(document.activeElement).toBe(field("Entry"));
    await user.clear(field("Entry"));
    await user.type(field("Entry"), "All of it melted.");
    fireEvent.change(screen.getByLabelText("When"), {
      target: { value: "2026-08-17T08:15" },
    });
    await user.click(form.getByRole("button", { name: "Save" }));

    const monday = under("Monday");
    expect(await monday.findByText("All of it melted.")).toBeTruthy();
    // Its rating came along.
    expect(monday.getByRole("img", { name: "Excellent, 5 of 5" })).toBeTruthy();
    expect(days()).toHaveLength(1);
    expect(sent()).toEqual([
      ["PUT day-ratings", { ratedOn: "2026-08-17", rating: 5 }],
      ["PUT snow", {
        body: "All of it melted.",
        expectedUpdatedAt: "2026-08-20T08:00:00Z",
        occurredAt: "2026-08-17T08:15:00.000Z",
        title: "First snow",
      }],
      ["DELETE five", undefined],
    ]);
  });

  it("says when an entry was changed elsewhere, and saves over it when asked again", async () => {
    const { sent } = await open({
      [LIST]: page([snow]),
      [ITEM]: jsonResponse({
        item: {
          ...snow,
          post: {
            ...(snow as PostItem).post,
            updatedAt: "2026-08-20T11:00:00Z",
          },
        },
        status: "ready",
      }),
      [REWRITE]: [problemResponse(409, { code: "journal_post_stale" }), writes],
    });
    await edit("First snow");
    await user.type(field("Title"), " of the year");
    await user.keyboard("{Enter}");
    expect((await screen.findByRole("alert")).textContent)
      .toContain("changed somewhere else");
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("link", { name: "First snow of the year" }))
      .toBeTruthy();
    expect(sent()).toMatchObject([
      ["PUT snow", { expectedUpdatedAt: "2026-08-20T08:00:00Z" }],
      ["PUT snow", { expectedUpdatedAt: "2026-08-20T11:00:00Z" }],
    ]);
  });

  it("closes an unchanged form at once, and asks before it drops changes", async () => {
    await open({ [LIST]: page([snow]) });
    const more = () =>
      screen.getByRole("button", { name: "More for First snow" });
    await edit("First snow");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(more());

    await edit("First snow");
    await user.type(field("Entry"), " And more.");
    await user.keyboard("{Escape}");
    await confirm("Cancel");
    expect(field("Entry").value).toContain("And more.");
    await press("Cancel");
    await confirm("Discard");
    expect(text()).not.toContain("And more.");
    expect(document.activeElement).toBe(more());
  });

  it("deletes a day’s only entry together with its rating, once asked", async () => {
    const { sent } = await open({
      [LIST]: page([snow, rating("five", "2026-08-16", 5)]),
      [DELETE]: [
        deleted,
        problemResponse(503, { detail: "Not now." }),
        deleted,
      ],
    });
    await choose("First snow", "Delete");
    expect((await screen.findByRole("alertdialog")).textContent)
      .toContain("The day’s rating goes with it.");
    await confirm("Delete");
    expect(await screen.findByText("Not now.")).toBeTruthy();
    expect(text()).toContain("First snow");
    await confirm("Delete");

    await waitFor(() => expect(screen.queryByRole("listitem")).toBeNull());
    expect(document.activeElement?.id).toBe("main-content");
    expect(sent().map(([line]) => line))
      .toEqual(["DELETE five", "DELETE snow", "DELETE snow"]);
  });

  it("changes or deletes how a day was, with what was said about it", async () => {
    const { sent } = await open({
      [LIST]: page([rating("two", "2026-08-13", 2, "Long day")]),
      [DELETE]: deleted,
      [RATE]: rates,
    });
    const form = await edit("how Thursday, August 13 was");
    await user.clear(field("A remark"));
    await user.click(form.getByRole("radio", { name: "All right" }));
    await user.click(form.getByRole("button", { name: "Save" }));

    await screen.findByRole("img", { name: "All right, 3 of 5" });
    expect(text()).not.toContain("Long day");
    await choose("how Thursday, August 13 was", "Delete");
    await confirm("Delete");
    await waitFor(() => expect(screen.queryByRole("listitem")).toBeNull());
    expect(sent()).toEqual([
      ["PUT day-ratings", { ratedOn: "2026-08-13", rating: 3 }],
      // The item keeps the id it was listed under, as an imported one must.
      ["DELETE two", undefined],
    ]);
  });

  it("reads further back, and tries again what did not load", async () => {
    const { calls } = await open({
      "GET /api/v1/journal?cursor=before": [
        problemResponse(503),
        page([dinner]),
      ],
      [LIST]: [
        problemResponse(503),
        page([
          post("early", "2026-08-20T07:00:00Z", "Coffee"),
        ], { nextCursor: "before" }),
      ],
    });
    await press("Try again");
    await screen.findByText("Coffee");
    await press("Show earlier");
    await press("Try again");
    await screen.findByText(/^Dinner at their place/);
    expect(days()).toEqual(["Today August 20", "Sunday August 16"]);
    expect(screen.queryByRole("button", { name: "Show earlier" })).toBeNull();
    expect(calls().filter((call) => call.includes("cursor"))).toHaveLength(2);
  });
});

describe("the page of one entry", () => {
  const itemPage = async (routes: ApiRoutes) => {
    const onLeave = vi.fn();
    const api = stubApi(routes);
    await renderIsland(
      <JournalItemPage
        itemId="snow"
        member={memberOf(workspaceSession())}
        onLeave={onLeave}
      />,
    );
    return { api, onLeave };
  };

  it("shows the entry its address names", async () => {
    const { calls } = await open(
      { [ITEM]: jsonResponse({ item: snow, status: "ready" }) },
      "/app/journal/snow",
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent)
      .toContain("August 16");
    expect(screen.getByRole("heading", { level: 2 }).textContent)
      .toBe("First snow");
    expect(calls()).toEqual([
      "GET /api/v1/session",
      "GET /api/v1/journal/items/snow",
    ]);
  });

  it("goes back to the journal once the entry is deleted", async () => {
    const { onLeave } = await itemPage({
      [DELETE]: deleted,
      [ITEM]: jsonResponse({ item: snow, status: "ready" }),
    });
    await choose("First snow", "Delete");
    await confirm("Delete");
    await waitFor(() => expect(onLeave).toHaveBeenCalledOnce());
  });

  it("says when the entry is not there any more", async () => {
    await itemPage({ [ITEM]: problemResponse(404) });
    expect(screen.getByRole("heading", { level: 1 }).textContent)
      .toBe("This entry isn’t here any more");
  });
});
