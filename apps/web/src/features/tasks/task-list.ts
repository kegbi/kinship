/**
 * What the Tasks page shows, in which group, and in which words.
 *
 * Where a task stands is settled when the list is read, not when its box is
 * ticked: a finished one stays in its place, struck through, so nothing moves
 * away under the finger and a slip is undone where it happened.
 */

import type {
  Task,
  TaskChangeInput,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import type { Member } from "../../lib/member.ts";
import {
  agoWords,
  clockTime,
  dayHead,
  dayOf,
  daysBetween,
  dueAllDay,
  lateSince,
  sentence,
} from "../../lib/when.ts";
import type { PersonChoice } from "../add/contact-draft.ts";
import { type Due, dueInstant, dueOf } from "../add/due.ts";

/** A task on the page; `finished` when it stands among the done ones. */
export interface Listed {
  readonly finished: boolean;
  readonly task: Task;
}

/** Nothing about an archived person changes, their tasks included. */
export const isHeld = ({ person }: Pick<Task, "person">): boolean =>
  person?.archived === true && person.unavailable !== true;

export const TASK_GROUPS = ["late", "today", "week", "later", "none"] as const;
export type TaskGroup = (typeof TASK_GROUPS)[number];

/** The week is the days that are said by their name; the rest is later. */
function groupOf(task: Task, today: string, timeZone: string): TaskGroup {
  if (!task.dueAt) return "none";
  const days = daysBetween(today, dayOf(task.dueAt, timeZone));
  if (days < 0) return "late";
  if (days === 0) return "today";
  return days < 8 ? "week" : "later";
}

const dueTime = (task: Task): number =>
  task.dueAt ? Date.parse(task.dueAt) : Number.MAX_SAFE_INTEGER;

/** The groups that have something, soonest first in each. */
export function taskGroups(
  listed: readonly Listed[],
  today: string,
  timeZone: string,
): readonly { readonly entries: readonly Listed[]; readonly id: TaskGroup }[] {
  const open = listed
    .filter(({ finished }) => !finished)
    .sort((left, right) => dueTime(left.task) - dueTime(right.task));
  return TASK_GROUPS.flatMap((id) => {
    const entries = open.filter(({ task }) =>
      groupOf(task, today, timeZone) === id
    );
    return entries.length > 0 ? [{ entries, id }] : [];
  });
}

const finishedTime = (task: Task): number =>
  Date.parse(task.completedAt ?? task.updatedAt);

/** The open ones as they stand, then the finished ones, newest first. */
function sorted(listed: readonly Listed[]): readonly Listed[] {
  return [
    ...listed.filter(({ finished }) => !finished),
    ...listed
      .filter(({ finished }) => finished)
      .sort((left, right) =>
        finishedTime(right.task) - finishedTime(left.task)
      ),
  ];
}

/**
 * The list once a page of tasks with this status is read, each task once.
 * The first page replaces what an earlier read of the same status brought.
 */
export function withPage(
  listed: readonly Listed[],
  tasks: readonly Task[],
  page: { readonly first: boolean; readonly status: Task["status"] },
): readonly Listed[] {
  const finished = page.status !== "open";
  const read = new Set(tasks.map(({ id }) => id));
  const kept = listed.filter((entry) =>
    !read.has(entry.task.id) &&
    !(page.first && entry.finished === finished &&
      (!finished || entry.task.status === page.status))
  );
  return sorted([...kept, ...tasks.map((task) => ({ finished, task }))]);
}

/** The list with one task as it is now: in its place, or first when new. */
export function withTask(
  listed: readonly Listed[],
  task: Task,
): readonly Listed[] {
  return listed.some((entry) => entry.task.id === task.id)
    ? listed.map((entry) =>
      entry.task.id === task.id ? { ...entry, task } : entry
    )
    : [{ finished: false, task }, ...listed];
}

export function withoutTask(
  listed: readonly Listed[],
  taskId: string,
): readonly Listed[] {
  return listed.filter(({ task }) => task.id !== taskId);
}

/** Everything where its status puts it, once the member asks for another view. */
export function rearranged(listed: readonly Listed[]): readonly Listed[] {
  return sorted(
    listed.map(({ task }) => ({ finished: task.status !== "open", task })),
  );
}

/** What stands at the end of a task's row. */
export interface TaskWhen {
  readonly instant: string;
  readonly late: boolean;
  /** The time of day, when the task has one and the day is still to come. */
  readonly time?: string;
  readonly words: string;
}

export function taskWhen(
  { finished, task }: Listed,
  today: string,
  member: Member,
  now = new Date(),
): TaskWhen | undefined {
  const zone = member.effectiveTimezone;
  if (task.status !== "open") {
    const instant = task.completedAt ?? task.updatedAt;
    const words = task.status === "cancelled"
      ? "Won’t do"
      : finished
      ? sentence(agoWords(dayOf(instant, zone), today))
      : "Done";
    return { instant, late: false, words };
  }
  const instant = task.dueAt;
  if (!instant) return undefined;
  const day = dayOf(instant, zone);
  const days = daysBetween(today, day);
  if (days < 0) {
    return { instant, late: true, words: lateSince(day, today) };
  }
  const time = dueAllDay(instant, zone)
    ? undefined
    : `by ${clockTime(instant, member)}`;
  if (days === 0) {
    // The heading says the day already.
    const late = Date.parse(instant) < now.getTime();
    return time ? { instant, late, words: time } : undefined;
  }
  return {
    instant,
    late: false,
    ...(time ? { time } : {}),
    words: dayHead(day, today, member.locale),
  };
}

/** A task's fields as its dialog holds them. */
export interface TaskDraft {
  readonly details: string;
  readonly due: Due | undefined;
  readonly person: PersonChoice | undefined;
  readonly title: string;
}

/**
 * What the member changed and nothing else, so a field someone else changed
 * meanwhile is not written back, and an untouched time keeps its precision.
 */
export function taskChange(
  task: Task,
  draft: TaskDraft,
  timeZone: string,
): Omit<TaskChangeInput, "expectedUpdatedAt"> {
  const title = draft.title.trim();
  const details = draft.details.trim();
  const due = dueOf(task.dueAt, timeZone);
  return {
    ...(title === task.title ? {} : { title }),
    ...(details === (task.description ?? "")
      ? {}
      : { description: details || null }),
    ...(draft.due?.day === due?.day && draft.due?.time === due?.time
      ? {}
      : { dueAt: dueInstant(draft.due, timeZone) ?? null }),
    ...(draft.person?.id === task.person?.id
      ? {}
      : { personId: draft.person?.id ?? null }),
  };
}
