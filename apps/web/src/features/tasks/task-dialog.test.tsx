// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Task } from "../../../../../packages/contracts/generated/auth-client.ts";
import type { Member } from "../../lib/member.ts";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../testing/api.ts";
import { ids } from "../../testing/fixtures.ts";
import { renderIsland } from "../../testing/render.tsx";
import { TaskDialog } from "./task-dialog.tsx";

const member: Member = {
  effectiveTimezone: "UTC",
  locale: "en",
  nameOrder: "given_family_nickname",
  role: "owner",
  workspaceId: ids.workspace,
};
const task: Task = {
  createdAt: "2026-08-18T10:00:00.000Z",
  dueAt: "2026-08-20T23:59:00.000Z",
  id: "00000000-0000-4000-8000-000000000900",
  person: { archived: false, id: ids.person, name: "Ada Lovelace" },
  status: "open",
  title: "Call Ada",
  updatedAt: "2026-08-18T10:00:00.000Z",
};
const later = "2026-08-19T08:00:00.000Z";

const READ = "GET /api/v1/tasks/:id";
const CHANGE = "PATCH /api/v1/tasks/:id";
const DELETE = "DELETE /api/v1/tasks/:id";

const answered = (value: Task) =>
  jsonResponse({ status: "saved", task: value });
const stale = () => problemResponse(409, { code: "task_stale" });

async function open(
  routes: ApiRoutes,
  opened: Pick<Task, "id"> | Task = task,
) {
  const api = stubApi(routes);
  const onClose = vi.fn();
  const onDeleted = vi.fn();
  const onSaved = vi.fn();
  await renderIsland(
    <TaskDialog
      member={member}
      onClose={onClose}
      onDeleted={onDeleted}
      onSaved={onSaved}
      task={opened}
    />,
  );
  const dialog = await screen.findByRole("dialog");
  return { api, dialog, onClose, onDeleted, onSaved };
}

const user = userEvent.setup();
const press = (name: string) =>
  user.click(screen.getByRole("button", { name }));
const words = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "What needs doing?" });

describe("the task dialog", () => {
  it("saves what was changed and hands over the task as it is saved", async () => {
    const saved = { ...task, title: "Call Ada back", updatedAt: later };
    const { api, onSaved } = await open({ [CHANGE]: answered(saved) });
    await expectNoAxeViolations();
    await user.clear(words());
    await user.type(words(), "Call Ada back");
    await press("Details");
    await user.type(
      screen.getByRole("textbox", { name: "Details" }),
      "After six",
    );
    await press("No date");
    await press("Remove Ada Lovelace");
    await press("Save");
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(api.bodies()).toEqual([{
      description: "After six",
      dueAt: null,
      expectedUpdatedAt: task.updatedAt,
      personId: null,
      title: "Call Ada back",
    }]);
  });

  it("drops a task", async () => {
    const { api, onSaved } = await open({ [CHANGE]: answered(task) });
    await press("Won’t do");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.bodies()).toEqual([
      { expectedUpdatedAt: task.updatedAt, status: "cancelled" },
    ]);
  });

  it.each([
    ["leaves a finished task finished when only its words change", "Save", {}],
    ["opens a finished task again", "Open again", { status: "open" }],
  ])("%s", async (_, button, status) => {
    const { api, onSaved } = await open({ [CHANGE]: answered(task) }, {
      ...task,
      completedAt: later,
      status: "completed",
    });
    await user.type(words(), "!");
    await press(button);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.bodies()).toEqual([
      { expectedUpdatedAt: task.updatedAt, title: "Call Ada!", ...status },
    ]);
  });

  it("keeps the words when someone changed the task meanwhile, and saves them next", async () => {
    const { api, onSaved } = await open({
      [CHANGE]: [stale(), answered(task)],
      [READ]: answered({ ...task, updatedAt: later }),
    });
    await user.type(words(), " tonight");
    await press("Save");
    await screen.findByRole("alert");
    expect(words().value).toBe("Call Ada tonight");
    await press("Save");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.bodies().at(-1)).toEqual({
      expectedUpdatedAt: later,
      title: "Call Ada tonight",
    });
  });

  it("deletes a task once the member said yes", async () => {
    const { api, onDeleted } = await open({
      [DELETE]: jsonResponse({ status: "deleted", taskId: task.id }),
    });
    await press("Delete task");
    const question = await screen.findByRole("alertdialog");
    expect(question.textContent).toContain(task.title);
    expect(api.calls()).toEqual([]);
    await user.click(
      within(question).getByRole("button", { name: "Delete task" }),
    );
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(task.id));
    expect(api.bodies()).toEqual([{ expectedUpdatedAt: task.updatedAt }]);
  });

  it("asks before it closes over words that are not saved", async () => {
    const { onClose } = await open({});
    await user.type(words(), " tomorrow");
    await user.keyboard("{Escape}");
    await screen.findByRole("alertdialog");
    expect(onClose).not.toHaveBeenCalled();
    await press("Discard");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("reads a task it only knows by its id, and only shows one whose person is archived", async () => {
    const { api, dialog } = await open({
      [READ]: answered({
        ...task,
        description: "Half now, half in January",
        person: { ...task.person!, archived: true },
      }),
    }, { id: task.id });
    expect(api.calls()).toEqual([`GET /api/v1/tasks/${task.id}`]);
    expect(dialog.textContent).toContain("Half now, half in January");
    expect(screen.getByRole("link", { name: "Ada Lovelace" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("changes a task that is left of somebody deleted", async () => {
    const { api, onSaved } = await open({ [CHANGE]: answered(task) }, {
      ...task,
      person: { ...task.person!, archived: true, unavailable: true },
    });
    await press("Remove Someone deleted");
    await press("Save");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.bodies()).toEqual([
      { expectedUpdatedAt: task.updatedAt, personId: null },
    ]);
  });
});
