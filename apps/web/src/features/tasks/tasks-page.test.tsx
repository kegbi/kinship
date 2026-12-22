// @vitest-environment happy-dom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Task } from "../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  afterRequests,
  type ApiRequest,
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../testing/api.ts";
import { ids, workspaceSession } from "../../testing/fixtures.ts";
import { drawShell, mountSettled } from "../../testing/render.tsx";
import { TASK_CHANGED_EVENT } from "../add/events.ts";
import { mountTasksPage } from "./tasks-page.tsx";
// The page loads these with the first press; no test should wait for that.
import "./due-menu.tsx";
import "./person-menu.tsx";
import "./task-dialog.tsx";

const LIST = "GET /api/v1/tasks";
const CREATE = "POST /api/v1/tasks";
const TICK = "PUT /api/v1/tasks/:id/completion";
const PEOPLE = "GET /api/v1/people";

const ada = { archived: false, id: ids.person, name: "Ada Lovelace" };
const grace = {
  archived: false,
  id: "00000000-0000-4000-8000-000000000101",
  name: "Grace Hopper",
};

let made = 0;
function task(title: string, fields: Partial<Task> = {}): Task {
  made += 1;
  return {
    createdAt: "2026-08-18T10:00:00.000Z",
    id: `00000000-0000-4000-8000-${String(made).padStart(12, "0")}`,
    status: "open",
    title,
    updatedAt: "2026-08-18T10:00:00.000Z",
    ...fields,
  };
}

const page = (items: readonly Task[], nextCursor?: string) =>
  jsonResponse({ items, status: "ready", ...(nextCursor && { nextCursor }) });
const saved = (value: Task) => jsonResponse({ status: "saved", task: value });
/** Answers a new task as the server saves it. */
const creates = ({ body }: ApiRequest) => {
  const { dueAt, personId, title } = body as Record<string, string>;
  return saved(task(title!, {
    ...(dueAt ? { dueAt } : {}),
    ...(personId ? { person: personId === ada.id ? ada : grace } : {}),
  }));
};
const people = jsonResponse({
  lifecycle: "active",
  people: [ada, grace].map(({ id, name }) => ({
    contactMethods: [],
    displayName: name,
    givenName: name.split(" ")[0],
    familyName: name.split(" ")[1],
    id,
  })),
  status: "ready",
});

const user = userEvent.setup();

async function open(routes: ApiRoutes = {}) {
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    [PEOPLE]: people,
    ...routes,
  });
  drawShell(
    `<main id="main-content" tabindex="-1"><div data-tasks></div></main>`,
  );
  await mountSettled(mountTasksPage);
  return api;
}

/** The titles under one heading, top to bottom. */
const under = (heading: string) =>
  within(screen.getByRole("region", { name: heading }))
    .queryAllByRole("listitem")
    .map((row) =>
      row.querySelector<HTMLElement>("[aria-haspopup]")!.textContent
    );
const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Add a task" });
const press = (name: string | RegExp) =>
  user.click(screen.getByRole("button", { name }));
const asked = (requests: readonly ApiRequest[]) =>
  requests
    .filter(({ method, url }) =>
      method === "GET" && url.pathname === "/api/v1/tasks"
    )
    .map(({ url }) => Object.fromEntries(url.searchParams));
const announceTask = (detail?: Task) => {
  const event = new CustomEvent(TASK_CHANGED_EVENT, {
    cancelable: true,
    detail,
  });
  act(() => void globalThis.dispatchEvent(event));
  return event.defaultPrevented;
};

describe("the Tasks page", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date("2026-08-20T12:00:00.000Z"),
      toFake: ["Date"],
    });
    onTestFinished(() => void vi.useRealTimers());
  });

  it("shows what is still to do, by when, with whom it is for", async () => {
    const api = await open({
      [LIST]: page([
        task("Send the photos", { dueAt: "2026-08-18T23:59:00.000Z" }),
        task("Call Ada", { dueAt: "2026-08-20T23:59:00.000Z", person: ada }),
        task("Fix the shelf"),
      ]),
    });
    expect(under("Late")).toEqual(["Send the photos"]);
    expect(under("Today")).toEqual(["Call Ada"]);
    expect(under("No date")).toEqual(["Fix the shelf"]);
    expect(screen.queryByRole("region", { name: "Later" })).toBeNull();
    expect(
      screen.getByRole("link", { name: /Ada Lovelace/ }).getAttribute("href"),
    ).toBe(`/app/people/${ada.id}`);
    expect(asked(api.requests())).toEqual([{ limit: "50", status: "open" }]);
    await expectNoAxeViolations();
  });

  it("adds a task with Enter, for someone and by a day, and is ready for the next", async () => {
    const api = await open({ [CREATE]: creates, [LIST]: page([]) });
    await user.type(field(), "Bring the book back");
    await user.click(screen.getByRole("combobox", { name: "Person" }));
    await user.click(await screen.findByRole("option", { name: /Ada/ }));
    await press("Due");
    await user.click(await screen.findByRole("button", { name: "Tomorrow" }));
    await waitFor(() => expect(document.activeElement).toBe(field()));
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(under("This week")).toEqual(["Bring the book back"])
    );
    expect(api.bodies()).toEqual([{
      dueAt: "2026-08-21T23:59:00.000Z",
      personId: ada.id,
      requestId: expect.any(String),
      title: "Bring the book back",
    }]);
    expect(field().value).toBe("");
    expect(document.activeElement).toBe(field());
    // Neither the person nor the day carries over to the next one.
    await user.type(field(), "Buy stamps{Enter}");
    await waitFor(() => expect(under("No date")).toEqual(["Buy stamps"]));
  });

  it("keeps the words that were not saved, and tries again without adding twice", async () => {
    const api = await open({
      [CREATE]: [problemResponse(503), creates],
      [LIST]: page([]),
    });
    await user.type(field(), "Buy stamps{Enter}");
    await screen.findByRole("alert");
    expect(field().value).toBe("Buy stamps");
    await press("Try again");
    await waitFor(() => expect(under("No date")).toEqual(["Buy stamps"]));
    const [first, second] = api.bodies() as { requestId: string }[];
    expect(second!.requestId).toBe(first!.requestId);
  });

  it("leaves a ticked task where it was, so it can be opened again", async () => {
    const shelf = task("Fix the shelf");
    const api = await open({
      [LIST]: page([shelf, task("Buy stamps")]),
      [TICK]: ({ body }) =>
        saved({
          ...shelf,
          status: (body as { completed: boolean }).completed
            ? "completed"
            : "open",
        }),
    });
    const sent = `PUT /api/v1/tasks/${shelf.id}/completion`;
    const box = screen.getByRole<HTMLInputElement>("checkbox", {
      name: /Fix the shelf/,
    });
    await user.click(box);
    await afterRequests(api, sent, 1);
    expect(box.checked).toBe(true);
    expect(under("No date")).toEqual(["Fix the shelf", "Buy stamps"]);
    await user.click(box);
    await afterRequests(api, sent, 2);
    expect(box.checked).toBe(false);
    expect(api.bodies()).toEqual([{ completed: true }, { completed: false }]);
  });

  it("shows what is finished only when asked, newest first", async () => {
    const api = await open({
      [`${LIST}?status=cancelled`]: page([
        task("Sell the car", {
          status: "cancelled",
          updatedAt: "2026-08-19T10:00:00.000Z",
        }),
      ]),
      [`${LIST}?status=completed`]: page([
        task("Book the hall", {
          completedAt: "2026-08-12T10:00:00.000Z",
          status: "completed",
        }),
        task("Order the cake", {
          completedAt: "2026-08-20T10:00:00.000Z",
          status: "completed",
        }),
      ]),
      [`${LIST}?status=open`]: page([]),
    });
    expect(asked(api.requests())).toHaveLength(1);
    await press("Show done");
    await waitFor(() =>
      expect(under("Done")).toEqual([
        "Order the cake",
        "Sell the car",
        "Book the hall",
      ])
    );
    await press("Show done");
    expect(screen.queryByRole("region", { name: "Done" })).toBeNull();
  });

  it("shows one person’s tasks alone, and adds new ones for them", async () => {
    const api = await open({
      [CREATE]: creates,
      [`${LIST}?personId=${ada.id}`]: page([task("Call Ada", { person: ada })]),
      [LIST]: page([task("Fix the shelf"), task("Call Ada", { person: ada })]),
    });
    await user.click(
      screen.getByRole("combobox", { name: "Show tasks for: Everyone" }),
    );
    await user.click(await screen.findByRole("option", { name: /Ada/ }));
    await waitFor(() => expect(under("No date")).toEqual(["Call Ada"]));
    await user.type(field(), "Write to Ada{Enter}");
    await waitFor(() =>
      expect(under("No date")).toEqual(["Write to Ada", "Call Ada"])
    );
    expect(api.bodies()).toEqual([
      expect.objectContaining({ personId: ada.id, title: "Write to Ada" }),
    ]);
    // Another person's task has no place here, so a message must tell of it.
    expect(announceTask(task("Call Grace", { person: grace }))).toBe(false);
    expect(under("No date")).toEqual(["Write to Ada", "Call Ada"]);
  });

  it("follows tasks added elsewhere on the page", async () => {
    await open({
      [LIST]: [
        page([]),
        page([task("Buy stamps"), task("Ask how it went", { person: ada })]),
      ],
    });
    expect(announceTask(task("Buy stamps"))).toBe(true);
    expect(under("No date")).toEqual(["Buy stamps"]);
    // A contact's follow-up is announced without the task itself.
    announceTask();
    await waitFor(() =>
      expect(under("No date")).toEqual(["Buy stamps", "Ask how it went"])
    );
  });

  it("changes a task from its title, and takes a deleted one away", async () => {
    const shelf = task("Fix the shelf");
    await open({
      "DELETE /api/v1/tasks/:id": jsonResponse({
        status: "deleted",
        taskId: shelf.id,
      }),
      [LIST]: page([shelf, task("Buy stamps")]),
      "PATCH /api/v1/tasks/:id": saved({
        ...shelf,
        dueAt: "2026-08-20T23:59:00.000Z",
      }),
    });
    const title = () => screen.getByRole("button", { name: "Fix the shelf" });
    await user.click(title());
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(title()));
    await user.click(title());
    await user.click(
      await screen.findByRole("button", { name: "Pick a date" }),
    );
    await user.click(screen.getByRole("button", { name: "Today" }));
    await press("Save");
    await waitFor(() => expect(under("Today")).toEqual(["Fix the shelf"]));
    await waitFor(() => expect(document.activeElement).toBe(title()));
    await user.click(title());
    await user.click(
      await screen.findByRole("button", { name: "Delete task" }),
    );
    await user.click(
      within(await screen.findByRole("alertdialog"))
        .getByRole("button", { name: "Delete task" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Fix the shelf" })).toBeNull()
    );
    expect(document.activeElement?.id).toBe("main-content");
  });

  it("loads more, and starts over when the list moved meanwhile", async () => {
    await open({
      [LIST]: [
        page([task("first")], "one"),
        page([task("second")], "two"),
        problemResponse(409, { code: "task_cursor_stale" }),
        page([task("first again")]),
      ],
    });
    await press("Load more tasks");
    await waitFor(() => expect(under("No date")).toEqual(["first", "second"]));
    await press("Load more tasks");
    await waitFor(() => expect(under("No date")).toEqual(["first again"]));
    expect(screen.queryByRole("button", { name: "Load more tasks" }))
      .toBeNull();
  });

  it("offers to try again when the tasks did not load", async () => {
    await open({
      [LIST]: [problemResponse(503), page([task("Buy stamps")])],
    });
    await press("Try again");
    await waitFor(() => expect(under("No date")).toEqual(["Buy stamps"]));
  });
});
