// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type {
  PersonRail,
  PersonTimelineItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  unreachable,
} from "../../testing/api.ts";
import { ids, revision } from "../../testing/fixtures.ts";
import { forgetContactOptions } from "../add/options.ts";
import {
  fact,
  facts,
  openPerson,
  PATH,
  personReady,
} from "./person.test-helper.tsx";

const ENTRY = "00000000-0000-4000-8000-000000000601";
const INTERACTIONS = "/api/v1/interactions";
const EVENTS = `${PATH}/life-events`;
const LATER = "2026-12-21T16:06:00.000000Z";
const saved = jsonResponse({ status: "saved" });

const entry = (
  kind: PersonTimelineItem["kind"],
  more: Partial<PersonTimelineItem>,
): PersonTimelineItem => ({
  datePrecision: "full",
  id: ENTRY,
  kind,
  occurredAt: "2026-12-20T18:30:00.000000Z",
  updatedAt: revision,
  ...more,
});
const call = entry("call", {
  contactWasCaller: true,
  excerpt: "Her new job\nShe starts in March.",
});
const talk = entry("conversation", {
  messages: ["Are you in town?", "From Friday on."].map((content, index) => ({
    content,
    direction: index === 0 ? "inbound" : "outbound",
    writtenAt: "2026-12-20T18:30:00.000000Z",
  })),
});
const move = entry("life-event", {
  calendarDate: { month: 9, year: 2021 },
  datePrecision: "year_month",
  title: "Moved to Lisbon",
});

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-21T16:05:00Z"),
    toFake: ["Date"],
  });
  onTestFinished(() => {
    vi.useRealTimers();
    forgetContactOptions();
  });
});

const open = (
  history: () => readonly PersonTimelineItem[],
  routes: ApiRoutes = {},
  rail: Partial<PersonRail> = {},
) =>
  openPerson({
    answer: () => personReady({ rail }),
    history,
    routes: {
      "GET /api/v1/communication-options": jsonResponse({
        availability: { call: true, conversation: true },
        channelTypes: [],
        status: "ready",
      }),
      "GET /api/v1/interaction-options": jsonResponse({
        activityTypes: [],
        availability: { activity: true, note: true },
        emotions: [],
        status: "ready",
      }),
      ...routes,
    },
  });

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const confirm = async (name: string) =>
  within(await screen.findByRole("alertdialog")).getByRole("button", { name });
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const landsOnHeading = () =>
  waitFor(() => expect(document.activeElement?.textContent).toBe("History"));

it("writes down a call above the history, and is ready for the next", async () => {
  const items: PersonTimelineItem[] = [];
  const page = await open(() => items, {
    [`POST ${INTERACTIONS}`]: () => {
      items.push(call);
      return jsonResponse({
        record: { id: ENTRY, kind: "call", person: { id: ids.person } },
        status: "created",
      }, 201);
    },
  });
  await page.user.click(button("Call"));
  await page.user.click(
    await screen.findByRole("button", {
      name: "They called",
    }),
  );
  await page.user.type(screen.getByRole("textbox"), call.excerpt!);
  await page.user.click(button("Save"));
  await screen.findByRole("button", { name: "More for Her new job" });
  expect(document.activeElement).toBe(button("What happened with Ada?"));
  expect(screen.getByRole("status").textContent).toBe("Saved.");
  expect(page.sent(`POST ${INTERACTIONS}`)).toEqual([{
    calledAt: "2026-12-21T16:05:00.000Z",
    contactWasCaller: true,
    content: call.excerpt,
    kind: "call",
    personId: ids.person,
    requestId: expect.any(String),
  }]);
});

it("does not lose the task that was to follow", async () => {
  const page = await open(() => [], {
    "POST /api/v1/tasks": [
      problemResponse(422, { detail: "Not now." }),
      jsonResponse({ status: "created", task: { id: ENTRY } }, 201),
    ],
    [`POST ${INTERACTIONS}`]: jsonResponse({
      record: { id: ENTRY, kind: "note", person: { id: ids.person } },
      status: "created",
    }, 201),
  });
  await page.user.click(button("What happened with Ada?"));
  await page.user.click(
    await screen.findByRole("button", {
      name: "Follow-up task",
    }),
  );
  await page.user.click(button("Tomorrow"));
  await page.user.click(button("Cancel"));
  await page.user.click(await confirm("Cancel"));
  await page.user.type(
    screen.getByRole("textbox", { name: /remember/u }),
    "She liked them",
  );
  await page.user.click(button("Save"));
  // A day alone is no task yet.
  const next = screen.getByRole("textbox", { name: "Follow-up task" });
  expect(document.activeElement).toBe(next);
  await page.user.type(next, "Send the photos");
  await page.user.click(button("Save"));
  // Only the note went through, so the task is offered again as it was.
  await page.user.click(
    await screen.findByRole("button", {
      name: "Add task",
    }),
  );
  await screen.findByRole("button", { name: "What happened with Ada?" });
  expect(page.sent(`POST ${INTERACTIONS}`)).toHaveLength(1);
  const [refused, added] = page.sent("POST /api/v1/tasks");
  expect(added).toEqual({ ...refused, requestId: expect.any(String) });
  expect(added).toMatchObject({
    dueAt: "2026-12-22T23:59:00.000Z",
    personId: ids.person,
    title: "Send the photos",
  });
});

it("sends only what was changed of a call", async () => {
  const page = await open(() => [call], {
    [`PATCH ${INTERACTIONS}/call/${ENTRY}`]: saved,
  });
  await page.choose("More for Her new job", "Edit");
  await page.user.click(
    await screen.findByRole("button", { name: "I called" }),
  );
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PATCH ${INTERACTIONS}/call/${ENTRY}`)).toEqual([
    { contactWasCaller: false, expectedUpdatedAt: revision },
  ]);
  await waitFor(() =>
    expect(document.activeElement).toBe(button("More for Her new job"))
  );
});

it("changes the messages of a talk one by one", async () => {
  const page = await open(() => [talk], {
    [`PATCH ${INTERACTIONS}/conversation/${ENTRY}`]: saved,
  });
  await page.choose("More for 2 messages", "Edit");
  await page.user.click(
    await screen.findByRole("button", { name: "Remove message 1" }),
  );
  expect(document.activeElement).toBe(button("Message"));
  await page.user.click(button("Message"));
  await page.user.keyboard("See you then.");
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PATCH ${INTERACTIONS}/conversation/${ENTRY}`)).toEqual([{
    expectedUpdatedAt: revision,
    messages: [
      {
        content: "From Friday on.",
        direction: "outbound",
        writtenAt: "2026-12-20T18:30:00.000Z",
      },
      // A moment later: at the same one the two could trade places.
      {
        content: "See you then.",
        direction: "inbound",
        writtenAt: "2026-12-20T18:30:00.001Z",
      },
    ],
  }]);
});

it("tells which address of theirs a message went to", async () => {
  const email = { id: "00000000-0000-4000-8000-000000000611", name: "Email" };
  const address = "00000000-0000-4000-8000-000000000612";
  let items = [talk];
  const page = await open(() => items, {
    "GET /api/v1/communication-options": jsonResponse({
      availability: { call: true, conversation: true },
      channelTypes: [email],
      status: "ready",
    }),
    [`PATCH ${INTERACTIONS}/conversation/${ENTRY}`]: () => {
      items = [{
        ...talk,
        channelType: email.name,
        contactMethod: "ada@example.test",
      }];
      return saved;
    },
  }, {
    "contact-methods": facts(fact("contact-methods", address, {
      isPrimary: true,
      labelIds: [],
      typeId: email.id,
      value: "ada@example.test",
    })),
  });
  await page.choose("More for 2 messages", "Edit");
  await page.user.selectOptions(
    await screen.findByRole("combobox", { name: "Sent with" }),
    "Email: ada@example.test",
  );
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PATCH ${INTERACTIONS}/conversation/${ENTRY}`)).toEqual([{
    channelTypeId: email.id,
    contactMethodId: address,
    expectedUpdatedAt: revision,
  }]);
  screen.getByText(/on Email · ada@example\.test/u);
});

it("says whose history a meeting goes from as well", async () => {
  const meeting = entry("activity", {
    participants: [
      { id: ids.person, name: "Ada" },
      { id: ENTRY, name: "Grace Hopper" },
    ],
    title: "Lunch",
  });
  const page = await open(() => [meeting]);
  await page.choose("More for Lunch", "Delete");
  within(await screen.findByRole("alertdialog")).getByText(/Grace Hopper/u);
});

it("deletes an entry after one question", async () => {
  let items = [call];
  const page = await open(() => items, {
    [`DELETE ${INTERACTIONS}/call/${ENTRY}`]: () => {
      items = [];
      return jsonResponse({ id: ENTRY, status: "deleted" });
    },
  });
  await page.choose("More for Her new job", "Delete");
  await page.user.click(await confirm("Delete call"));
  await isClosed();
  await landsOnHeading();
  expect(screen.queryByText("Her new job")).toBeNull();
  expect(page.sent(`DELETE ${INTERACTIONS}/call/${ENTRY}`))
    .toEqual([{ expectedUpdatedAt: revision }]);
});

it("shows one kind only, and says what was saved out of sight", async () => {
  const page = await open(() => [call], {
    [`POST ${INTERACTIONS}`]: jsonResponse({
      record: { id: ENTRY, kind: "note", person: { id: ids.person } },
      status: "created",
    }, 201),
  });
  await page.user.click(button(/^Show in the history/u));
  await page.user.click(
    await screen.findByRole("menuitemradio", { name: "Calls" }),
  );
  await waitFor(() =>
    expect(page.api.calls().at(-1)).toMatch(/timeline\?.*kind=call/u)
  );
  await page.user.click(button("What happened with Ada?"));
  await page.user.type(await screen.findByRole("textbox"), "Likes figs");
  await page.user.click(button("Save"));
  await waitFor(() =>
    expect(document.querySelector("#app-toasts")!.textContent)
      .toContain("Saved.")
  );
  await page.user.click(button("Show in the history: Calls"));
  const chosen = await screen.findByRole("menuitemradio", { name: "Calls" });
  expect(chosen.getAttribute("aria-checked")).toBe("true");
});

it("takes a life event with as much of its date as is known", async () => {
  const page = await open(() => [], {
    [`GET ${EVENTS}`]: jsonResponse({ events: [], status: "ready", types: [] }),
    [`POST ${EVENTS}`]: [
      unreachable,
      jsonResponse({ status: "created" }, 201),
    ],
  });
  await page.choose("Add a detail", /life/iu);
  await page.user.type(
    await screen.findByRole("textbox", { name: "What happened?" }),
    "Moved to Lisbon",
  );
  await page.fill(screen.getByRole("textbox", { name: "Day" }), "4");
  await page.fill(screen.getByRole("textbox", { name: "Year" }), "2021");
  await page.user.click(button("Save"));
  expect((await screen.findByRole("alert")).textContent)
    .toMatch(/Choose the month too/u);
  await page.user.clear(screen.getByRole("textbox", { name: "Day" }));
  await page.user.click(button("Save"));
  // The server could not tell a second one from the first.
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toMatch(/may be saved/u)
  );
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`POST ${EVENTS}`).at(-1)).toEqual({
    name: "Moved to Lisbon",
    precision: "year",
    year: 2021,
  });
});

it("goes ahead with a life event that was changed elsewhere meanwhile", async () => {
  let item = move;
  const page = await open(() => [item], {
    [`GET ${EVENTS}`]: jsonResponse({
      events: [{
        date: { month: 9, precision: "year_month", year: 2021 },
        id: ENTRY,
        name: "Moved to Lisbon",
        updatedAt: revision,
      }],
      status: "ready",
      types: [],
    }),
    [`PATCH ${EVENTS}/${ENTRY}`]: [
      () => {
        item = { ...move, updatedAt: LATER };
        return problemResponse(409, { code: "life_event_stale" });
      },
      saved,
    ],
  });
  await page.choose("More for Moved to Lisbon", "Edit");
  await page.fill(
    await screen.findByRole("textbox", { name: "What happened?" }),
    "Moved to Porto",
  );
  await page.user.click(button("Save"));
  expect((await screen.findByRole("alert")).textContent)
    .toMatch(/somewhere else/u);
  await page.user.click(button("Save"));
  await isClosed();
  expect(
    page.sent(`PATCH ${EVENTS}/${ENTRY}`).map(({ expectedUpdatedAt, name }) => [
      name,
      expectedUpdatedAt,
    ]),
  ).toEqual([["Moved to Porto", revision], ["Moved to Porto", LATER]]);
});
