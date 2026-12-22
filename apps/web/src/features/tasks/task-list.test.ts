import { describe, expect, it } from "vitest";
import type { Task } from "../../../../../packages/contracts/generated/auth-client.ts";
import type { Member } from "../../lib/member.ts";
import {
  type Listed,
  rearranged,
  taskChange,
  taskGroups,
  taskWhen,
  withPage,
  withTask,
} from "./task-list.ts";

const member: Member = {
  effectiveTimezone: "America/New_York",
  locale: "en-GB",
  nameOrder: "given_family_nickname",
  role: "owner",
  workspaceId: "w",
};
const zone = member.effectiveTimezone;
const today = "2026-08-20";

function task(title: string, fields: Partial<Task> = {}): Task {
  return {
    createdAt: "2026-08-01T10:00:00.000Z",
    id: title,
    status: "open",
    title,
    updatedAt: "2026-08-01T10:00:00.000Z",
    ...fields,
  };
}

const standing = (tasks: readonly Task[], finished = false) =>
  tasks.map((task): Listed => ({ finished, task }));
const titles = (listed: readonly Listed[]) =>
  listed.map(({ task }) => task.title);
const grouped = (listed: readonly Listed[]) =>
  Object.fromEntries(
    taskGroups(listed, today, zone).map(({ entries, id }) => [
      id,
      titles(entries),
    ]),
  );

describe("the task list", () => {
  it("groups tasks by the member's own day, soonest first", () => {
    const listed = standing([
      task("someday"),
      // 23:59 on the 20th in New York, already the 21st in UTC.
      task("today", { dueAt: "2026-08-21T03:59:00.000Z" }),
      task("this morning", { dueAt: "2026-08-20T13:00:00.000Z" }),
      task("yesterday", { dueAt: "2026-08-20T03:59:00.000Z" }),
      task("in a week", { dueAt: "2026-08-28T03:59:00.000Z" }),
      task("in eight days", { dueAt: "2026-08-29T03:59:00.000Z" }),
    ]);
    expect(grouped(listed)).toEqual({
      late: ["yesterday"],
      later: ["in eight days"],
      none: ["someday"],
      today: ["this morning", "today"],
      week: ["in a week"],
    });
  });

  it("says when a task is due, or how it ended", () => {
    const words = (fields: Partial<Task>, finished = false) => {
      const when = taskWhen(
        { finished, task: task("t", fields) },
        today,
        member,
        new Date("2026-08-20T16:00:00.000Z"),
      );
      return when && [when.words, when.time, when.late].filter(Boolean);
    };
    expect(words({})).toBeUndefined();
    expect(words({ dueAt: "2026-08-21T03:59:00.000Z" })).toBeUndefined();
    expect(words({ dueAt: "2026-08-20T21:00:00.000Z" })).toEqual(["by 17:00"]);
    expect(words({ dueAt: "2026-08-20T13:00:00.000Z" }))
      .toEqual(["by 09:00", true]);
    expect(words({ dueAt: "2026-08-20T03:59:00.000Z" }))
      .toEqual(["Yesterday", true]);
    expect(words({ dueAt: "2026-08-18T21:00:00.000Z" }))
      .toEqual(["2 days late", true]);
    expect(words({ dueAt: "2026-08-21T21:00:00.000Z" }))
      .toEqual(["Tomorrow", "by 17:00"]);
    const done = {
      completedAt: "2026-08-19T12:00:00.000Z",
      dueAt: "2026-08-18T21:00:00.000Z",
      status: "completed",
    } as const;
    expect(words(done)).toEqual(["Done"]);
    expect(words(done, true)).toEqual(["Yesterday"]);
    expect(words({ status: "cancelled" })).toEqual(["Won’t do"]);
  });

  it("leaves a ticked task in its place until the view is asked for again", () => {
    const [first, second] = [task("first"), task("second")];
    const ticked = withTask(standing([first, second]), {
      ...first,
      completedAt: "2026-08-20T12:00:00.000Z",
      status: "completed",
    });
    expect(grouped(ticked)).toEqual({ none: ["first", "second"] });
    expect(grouped(rearranged(ticked))).toEqual({ none: ["second"] });
  });

  it("lists each finished task once, newest first, however the pages come", () => {
    const done = (title: string, day: number) =>
      task(title, {
        completedAt: `2026-08-${day}T12:00:00.000Z`,
        status: "completed",
      });
    const ticked = standing([done("ticked just now", 20), task("open")]);
    const completed = withPage(
      ticked,
      [done("older", 11), done("ticked just now", 20)],
      { first: true, status: "completed" },
    );
    const all = withPage(
      completed,
      [task("dropped", {
        status: "cancelled",
        updatedAt: "2026-08-15T12:00:00.000Z",
      })],
      { first: true, status: "cancelled" },
    );
    expect(titles(all)).toEqual([
      "open",
      "ticked just now",
      "dropped",
      "older",
    ]);
    // Read again, the first page stands for everything it held before.
    expect(
      titles(withPage(all, [done("newest", 21)], {
        first: true,
        status: "completed",
      })),
    ).toEqual(["open", "newest", "dropped"]);
  });

  it("sends only what the member changed", () => {
    const was = task("Call Ada", {
      description: "About the summer",
      // Seconds that no field can show must survive an edit of the words.
      dueAt: "2026-08-20T21:00:30.000Z",
      person: { archived: false, id: "ada", name: "Ada Lovelace" },
    });
    const draft = {
      details: "About the summer",
      due: { day: "2026-08-20", time: "17:00" },
      person: { id: "ada", name: "Ada" },
      title: "Call Ada",
    };
    expect(taskChange(was, draft, zone)).toEqual({});
    expect(
      taskChange(was, { ...draft, title: " Call Ada back " }, zone),
    ).toEqual({ title: "Call Ada back" });
    expect(
      taskChange(was, {
        details: " ",
        due: undefined,
        person: undefined,
        title: "Call Ada",
      }, zone),
    ).toEqual({ description: null, dueAt: null, personId: null });
    expect(
      taskChange(was, { ...draft, due: { day: "2026-08-22", time: "" } }, zone),
    ).toEqual({ dueAt: "2026-08-23T03:59:00.000Z" });
  });
});
