// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type {
  Reminder,
  StayInTouchCadence,
  Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  type ApiRoutes,
  jsonResponse,
  unreachable,
} from "../../testing/api.ts";
import { ids, revision } from "../../testing/fixtures.ts";
import {
  openPerson,
  PERSON,
  personReady,
  ready,
} from "./person.test-helper.tsx";

const REMINDER = "/api/v1/reminders/00000000-0000-4000-8000-000000000501";
const TASK = "/api/v1/tasks/00000000-0000-4000-8000-000000000502";
const idOf = (path: string) => path.split("/").at(-1)!;
const LATER = "2026-12-21T16:06:00.000000Z";

const pension: Reminder = {
  anchorOn: "2026-12-28",
  createdAt: revision,
  id: idOf(REMINDER),
  isActive: true,
  nextOccurrence: {
    attemptCount: 0,
    deliverAt: "2026-12-28T09:00:00.000000Z",
    id: idOf(REMINDER),
    occursOn: "2026-12-28",
    status: "pending",
  },
  personId: ids.person,
  recurrenceInterval: 1,
  recurrenceUnit: "none",
  sendTime: "09:00:00",
  title: "Ask about the pension",
  updatedAt: revision,
};
const cake: Task = {
  createdAt: revision,
  dueAt: "2026-12-23T23:59:00.000000Z",
  id: idOf(TASK),
  person: { archived: false, id: ids.person, name: "Ada" },
  status: "open",
  title: "Order the cake",
  updatedAt: revision,
};

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-21T16:05:00Z"),
    toFake: ["Date"],
  });
  onTestFinished(() => void vi.useRealTimers());
});

/** The page, with whatever `known` holds at each read. */
function open(
  known: {
    cadences?: readonly StayInTouchCadence[];
    reminders?: readonly Reminder[];
    tasks?: readonly Task[];
  },
  routes: ApiRoutes = {},
) {
  return openPerson({
    answer: () =>
      personReady({
        rail: {
          reminders: ready({
            cadences: known.cadences ?? [],
            reminders: known.reminders ?? [],
            status: "ready",
          }),
          tasks: ready({ items: known.tasks ?? [], status: "ready" }),
        },
      }),
    routes,
  });
}

const ahead = () => screen.getByRole("region", { name: "Coming up" });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const landsOnHeading = () =>
  waitFor(() => expect(document.activeElement?.textContent).toBe("Coming up"));

it("moves a reminder to another time, and to a rhythm of one’s own", async () => {
  const known = { reminders: [pension] };
  const page = await open(known, {
    [`PATCH ${REMINDER}`]: jsonResponse({ reminder: pension, status: "saved" }),
  });
  await page.user.click(button(pension.title));
  await page.fill(await screen.findByLabelText("At"), "17:30");
  await page.user.click(button("Save"));
  await isClosed();
  await page.user.click(button(pension.title));
  await page.user.selectOptions(
    await screen.findByRole("combobox", { name: "Repeat" }),
    "Another",
  );
  await page.fill(screen.getByRole("textbox", { name: "How many" }), "10");
  await page.user.selectOptions(
    screen.getByRole("combobox", { name: /^Days, weeks/u }),
    "days",
  );
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PATCH ${REMINDER}`)).toEqual([
    { expectedUpdatedAt: revision, sendTime: "17:30" },
    {
      anchorOn: "2026-12-28",
      expectedUpdatedAt: revision,
      recurrenceInterval: 10,
      recurrenceUnit: "day",
    },
  ]);
});

it("does not take a reminder for a time that has been, unless it comes again", async () => {
  const page = await open({ reminders: [pension] }, {
    [`PATCH ${REMINDER}`]: jsonResponse({ reminder: pension, status: "saved" }),
  });
  await page.user.click(button(pension.title));
  await page.fill(await screen.findByLabelText("On"), "2026-12-21");
  await page.user.click(button("Save"));
  expect((await screen.findByRole("alert")).textContent)
    .toMatch(/still to come/u);
  expect(page.sent(`PATCH ${REMINDER}`)).toEqual([]);
  await page.user.selectOptions(
    screen.getByRole("combobox", { name: "Repeat" }),
    "Every year",
  );
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PATCH ${REMINDER}`)).toHaveLength(1);
});

it("pauses a reminder without dropping what was typed, and keeps it at hand", async () => {
  const known = { reminders: [pension] };
  const page = await open(known, {
    [`PATCH ${REMINDER}`]: ({ body }) => {
      const { title } = body as { title: string };
      known.reminders = [{ ...pension, title, updatedAt: LATER }];
      return jsonResponse({ reminder: known.reminders[0], status: "saved" });
    },
    [`PUT ${REMINDER}/active`]: ({ body }) => {
      const { active: isActive } = body as { active: boolean };
      known.reminders = [{ ...known.reminders[0]!, isActive }];
      return jsonResponse({ reminder: known.reminders[0], status: "saved" });
    },
  });
  await page.user.click(button(pension.title));
  await page.fill(
    await screen.findByRole("textbox", { name: "Remind me to" }),
    "Ask about the house",
  );
  await page.user.click(button("Pause it"));
  await isClosed();
  await landsOnHeading();
  within(ahead()).getByText("1 paused or past reminder");
  await page.user.click(button("Ask about the house"));
  await page.user.click(
    await screen.findByRole("button", {
      name: "Start it again",
    }),
  );
  await waitFor(() => within(ahead()).getByRole("heading", { name: "Mon 28" }));
  expect(page.sent(`PUT ${REMINDER}/active`))
    .toEqual([{ active: false }, { active: true }]);
});

it("deletes a reminder after one question", async () => {
  const known = { reminders: [pension] };
  const page = await open(known, {
    [`DELETE ${REMINDER}`]: () => {
      known.reminders = [];
      return jsonResponse({ reminderId: pension.id, status: "deleted" });
    },
  });
  await page.user.click(button(pension.title));
  await page.user.click(
    await screen.findByRole("button", { name: "Delete reminder" }),
  );
  await page.user.click(
    within(await screen.findByRole("alertdialog"))
      .getByRole("button", { name: "Delete reminder" }),
  );
  await isClosed();
  await landsOnHeading();
  expect(within(ahead()).queryByText(pension.title)).toBeNull();
});

it("leaves one that came with a task to the task, but for pausing it", async () => {
  const page = await open({ reminders: [{ ...pension, follows: "task" }] }, {
    [`PUT ${REMINDER}/active`]: jsonResponse({
      reminder: pension,
      status: "saved",
    }),
  });
  await page.user.click(button(pension.title));
  const dialog = await screen.findByRole("dialog", { name: pension.title });
  expect(within(dialog).queryByRole("textbox")).toBeNull();
  await page.user.click(button("Pause it"));
  await isClosed();
  expect(page.sent(`PUT ${REMINDER}/active`)).toEqual([{ active: false }]);
});

it("keeps a finished task in its place until the page is read again", async () => {
  const known = { tasks: [cake] };
  const finished: Task = { ...cake, status: "completed", updatedAt: LATER };
  const page = await open(known, {
    [`DELETE ${TASK}`]: jsonResponse({ status: "deleted", taskId: cake.id }),
    [`PUT ${TASK}/completion`]: () => {
      known.tasks = [];
      return jsonResponse({ status: "saved", task: finished });
    },
  });
  const tick = within(ahead()).getByRole("checkbox", {
    name: /Order the cake/u,
  });
  await page.user.click(tick);
  await waitFor(() => expect((tick as HTMLInputElement).checked).toBe(true));
  // It can still be opened, as the server saved it, and deleted from there.
  await page.user.click(button("Order the cake"));
  await page.user.click(
    await screen.findByRole("button", { name: "Delete task" }),
  );
  await page.user.click(
    within(await screen.findByRole("alertdialog"))
      .getByRole("button", { name: "Delete task" }),
  );
  await isClosed();
  await landsOnHeading();
  expect(page.sent(`DELETE ${TASK}`)).toEqual([{ expectedUpdatedAt: LATER }]);
  expect(within(ahead()).queryByText("Order the cake")).toBeNull();
});

it("says that something is missing rather than that nothing is planned", async () => {
  let isDown = true;
  const page = await openPerson({
    answer: () =>
      personReady(isDown ? { rail: { tasks: { status: "unavailable" } } } : {}),
  });
  expect(within(ahead()).queryByText(/Nothing planned/u)).toBeNull();
  isDown = false;
  await page.user.click(
    within(ahead()).getByRole("button", { name: "Try again" }),
  );
  await within(ahead()).findByText(/Nothing planned/u);
  expect(page.sent(PERSON)).toHaveLength(2);
});

it("sends the same rhythm again when the first answer was lost", async () => {
  const path = "/api/v1/stay-in-touch-cadences";
  const page = await open({}, {
    [`POST ${path}`]: [
      unreachable,
      jsonResponse({ status: "created" }, 201),
    ],
  });
  await page.choose("Add a detail", "How often to be in touch");
  await page.user.click(await screen.findByRole("button", { name: "Another" }));
  const count = screen.getByRole("textbox", { name: "How many" });
  await page.fill(count, "0");
  await page.user.click(button("Save"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/1 to 100/u);
  await page.fill(count, "5");
  await page.user.click(button("Save"));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent)
      .toMatch(/won’t be saved twice/u)
  );
  await page.user.click(button("Save"));
  await isClosed();
  const [first, second] = page.sent(`POST ${path}`);
  expect(first).toMatchObject({ intervalCount: 5, intervalUnit: "month" });
  expect(second).toEqual(first);
});
