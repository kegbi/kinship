// @vitest-environment happy-dom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type {
  Interaction,
  TodayAttention,
  TodayAttentionItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../testing/api.ts";
import { workspaceSession } from "../../testing/fixtures.ts";
import { drawShell, mountSettled } from "../../testing/render.tsx";
import { TASK_CHANGED_EVENT } from "../add/events.ts";
import { mountToday } from "./today-page.tsx";

const ATTENTION = "GET /api/v1/today/attention";
const RECENT = "GET /api/v1/today/recent-people";
const PINNED = "GET /api/v1/today/favorite-notes";
const LATELY = "GET /api/v1/today/recent-activity";
const PEOPLE = "GET /api/v1/people";

const id = (end: number) =>
  `00000000-0000-4000-8000-${String(end).padStart(12, "0")}`;
const someone = (end: number, name: string) => ({
  archived: false,
  id: id(end),
  name,
});
const joe = someone(1, "Joe Bloggs");
const jane = someone(2, "Jane Doe");

const ladder: TodayAttentionItem = {
  dueAt: "2026-12-19T23:59:00Z",
  id: id(10),
  kind: "task",
  person: joe,
  title: "Return the ladder",
};
const later = (day: number): TodayAttentionItem => ({
  dueAt: `2027-01-0${day}T23:59:00Z`,
  id: id(20 + day),
  kind: "task",
  title: `Plan ${day}`,
});
const attention = (
  groups: Partial<TodayAttention["attention"]> = {},
  upcoming: readonly TodayAttentionItem[] = [],
  date = "2026-12-21",
) =>
  jsonResponse({
    attention: { nextSevenDays: [], overdue: [], today: [], ...groups },
    date,
    status: "ready",
    timezone: "UTC",
    upcoming,
  });
const items = (list: readonly Interaction[] = []) =>
  jsonResponse({ items: list, status: "ready" });
const opened = (people: readonly unknown[] = [joe]) =>
  jsonResponse({ people, status: "ready" });
const note: Interaction = {
  body: "Allergic to nuts.\nCarries a pen.",
  createdAt: "2026-12-20T09:00:00Z",
  id: id(13),
  isFavorited: true,
  kind: "note",
  participants: [jane],
  updatedAt: "2026-12-20T09:00:00Z",
};

const user = userEvent.setup();
const region = (name: string) => screen.getByRole("region", { name });
const press = (name: string) =>
  user.click(screen.getByRole("button", { name }));

async function open(routes: ApiRoutes = {}) {
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    [ATTENTION]: attention(),
    [LATELY]: items(),
    [PINNED]: items(),
    [RECENT]: opened(),
    ...routes,
  });
  drawShell(
    `<main id="main-content" tabindex="-1"><div data-today></div></main>`,
  );
  await mountSettled(mountToday);
  return api;
}

describe("Today", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date("2026-12-21T12:00:00Z"),
      toFake: ["Date"],
    });
    onTestFinished(() => void vi.useRealTimers());
  });

  it("says what the day holds, whose turn it is, and what was written last", async () => {
    await open({
      [ATTENTION]: attention({
        overdue: [ladder, {
          dueAt: "2026-12-14T09:00:00Z",
          id: id(11),
          intervalCount: 2,
          intervalUnit: "week",
          kind: "cadence",
          person: jane,
          title: "Reconnect with Jane Doe",
        }],
      }),
      [LATELY]: items([note, {
        emotions: [],
        happenedAt: "2026-12-19T18:00:00Z",
        id: id(14),
        kind: "activity",
        participants: [jane, joe],
        summary: "Dinner",
        updatedAt: "2026-12-19T18:00:00Z",
      }]),
      [PINNED]: items([note]),
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Monday, December 21",
    );
    screen.getByText("One thing is late.");
    expect(
      within(region("Agenda")).getByRole("link", { name: "Return the ladder" })
        .getAttribute("href"),
    ).toBe(`/app/people/${joe.id}?section=tasks`);
    const turn = within(region("Time to reach out"));
    turn.getByText("7 days late");
    expect(
      turn.getByRole("button", { name: "Log contact with Jane Doe" })
        .dataset.personId,
    ).toBe(jane.id);
    within(region("Recently opened")).getByRole("link", { name: "Joe Bloggs" });
    expect(
      within(region("Pinned notes")).getByRole("link").textContent,
    ).toBe("Allergic to nuts.Jane Doe");
    expect(
      within(region("Lately")).getAllByRole("listitem")
        .map(({ textContent }) => textContent),
    ).toEqual([
      "YesterdayJane Doe Allergic to nuts.",
      "Sat 19Dinner with Jane Doe and Joe Bloggs",
    ]);
    await expectNoAxeViolations();
  });

  it("finishes a task where it stands, and counts it no more", async () => {
    await open({
      [ATTENTION]: attention({ overdue: [ladder] }),
      "PUT /api/v1/tasks/:id/completion": ({ body, params }) =>
        jsonResponse({
          status: "saved",
          task: {
            createdAt: "2026-12-01T09:00:00Z",
            id: params.id,
            status: (body as { completed: boolean }).completed
              ? "completed"
              : "open",
            title: "Return the ladder",
            updatedAt: "2026-12-21T12:00:00Z",
          },
        }),
    });
    const box = screen.getByRole("checkbox", {
      name: "Done: Return the ladder",
    });
    await user.click(box);
    await screen.findByText(/^Nothing is due today/u);
    expect(screen.getByRole("checkbox")).toBe(box);
    await user.click(box);
    await screen.findByText("One thing is late.");
  });

  it("ends a reminder that never arrived", async () => {
    const api = await open({
      [ATTENTION]: [
        attention({
          overdue: [{
            channel: "email",
            dueAt: "2026-12-20T09:00:00Z",
            id: id(12),
            kind: "reminder",
            occursOn: "2026-12-20",
            person: joe,
            reminderStatus: "failed",
            title: "Water the plants",
          }],
        }),
        attention(),
      ],
      "PUT /api/v1/reminder-occurrences/:id/acknowledgement": jsonResponse({
        status: "acknowledged",
      }),
    });
    await press("Dismiss: Water the plants");
    await waitFor(() =>
      expect(screen.queryByText("Water the plants")).toBeNull()
    );
    expect(api.calls()).toContain(
      `PUT /api/v1/reminder-occurrences/${id(12)}/acknowledgement`,
    );
  });

  it("keeps the rest of the month in a line until it is opened", async () => {
    await open({
      [ATTENTION]: attention({}, [
        later(1),
        later(2),
        later(3),
        later(4),
      ]),
    });
    expect(screen.queryByText("Plan 4")).toBeNull();
    await press("1 more");
    screen.getByText("Plan 4");
  });

  it("says which part didn’t load, and asks for it again", async () => {
    await open({
      [PINNED]: [problemResponse(503), items([note])],
      [ATTENTION]: attention({ overdue: [ladder] }),
    });
    screen.getByText("Return the ladder");
    expect(screen.getByRole("alert").textContent).toContain("pinned notes");
    await press("Try again");
    await waitFor(() => region("Pinned notes"));
  });

  it("follows what is added, and the date", async () => {
    await open({
      [ATTENTION]: [
        attention(),
        attention({ overdue: [ladder] }),
        attention({}, [], "2026-12-22"),
      ],
    });
    screen.getByText("Nothing is planned for the next 30 days.");
    act(() => void globalThis.dispatchEvent(new Event(TASK_CHANGED_EVENT)));
    await screen.findByText("Return the ladder");
    vi.setSystemTime(new Date("2026-12-22T06:00:00Z"));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await screen.findByRole("heading", { name: "Tuesday, December 22" });
  });

  it("asks for the first names only where there is nobody", async () => {
    const people = (total: number) =>
      jsonResponse({ lifecycle: "active", people: [], status: "ready", total });
    await open({ [PEOPLE]: people(0), [RECENT]: opened([]) });
    await screen.findByRole("heading", {
      level: 1,
      name: "Who do you want to keep up with?",
    });
    document.body.innerHTML = "";
    await open({ [PEOPLE]: people(3), [RECENT]: opened([]) });
    await screen.findByText("Nothing is planned for the next 30 days.");
  });
});
