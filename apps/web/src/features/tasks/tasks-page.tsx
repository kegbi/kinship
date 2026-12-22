/**
 * The Tasks page: a line that adds one, and everything still to do in the
 * order it matters. One person's tasks can be shown alone, and the finished
 * ones at the end. Pressing a task's words opens it for changing.
 */

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import {
  listTasks,
  type Task,
  type TaskPerson,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  LoadMore,
  mountIsland,
  useLatestRequest,
  useWindowEvents,
} from "../../islands/core/index.ts";
import { chevronDownIcon } from "../../lib/icons.ts";
import { loadMember, type Member, todayOf } from "../../lib/member.ts";
import { DELETED_PERSON, nameInitials } from "../../lib/person-name.ts";
import { exactTime } from "../../lib/when.ts";
import type { PersonChoice } from "../add/contact-draft.ts";
import { TASK_CHANGED_EVENT } from "../add/events.ts";
import { useOnDemand } from "../../islands/core/on-demand.ts";
import { OnDemandMenu } from "../../components/ui/on-demand-menu.tsx";
import { TaskAdd } from "./task-add.tsx";
import {
  isHeld,
  type Listed,
  rearranged,
  type TaskGroup,
  taskGroups,
  taskWhen,
  withoutTask,
  withPage,
  withTask,
} from "./task-list.ts";
import { TaskTick } from "./task-tick.tsx";

export const TASKS_PAGE_ISLAND = "tasks-page";

const titleId = (taskId: string) => `task-${taskId}`;

/** The largest page the API serves. */
const PAGE_SIZE = 50;

const GROUP_NAMES: Readonly<Record<TaskGroup, string>> = {
  late: "Late",
  later: "Later",
  none: "No date",
  today: "Today",
  week: "This week",
};

export function TasksPage({ member }: { readonly member: Member }) {
  const [person, setPerson] = useState<PersonChoice | undefined>();
  const [showDone, setShowDone] = useState(false);
  const who = person?.name ?? "Everyone";
  return (
    <>
      <header className="page-head">
        <h1>Tasks</h1>
        <div className="page-actions">
          <OnDemandMenu
            aria-label={`Show tasks for: ${who}`}
            className="chip task-filter"
            load={async () => (await import("./person-menu.tsx")).PersonMenu}
            menu={{
              any: "Everyone",
              label: "Show tasks for",
              member,
              onChange: setPerson,
              value: person,
            }}
            opens="list"
            {...(person ? { "data-on": "" } : {})}
          >
            <span>{who}</span>
            <Icon path={chevronDownIcon} />
          </OnDemandMenu>
          <button
            aria-pressed={showDone}
            className="chip"
            onClick={() => setShowDone(!showDone)}
            type="button"
          >
            Show done
          </button>
        </div>
      </header>
      <TaskAdd member={member} person={person} />
      <TaskLists
        key={person?.id ?? ""}
        member={member}
        person={person}
        showDone={showDone}
      />
    </>
  );
}

interface Reading {
  readonly cursor?: string | undefined;
  readonly is: "failed" | "idle" | "loading" | "ready";
}

/** One status' tasks, page after page. */
function usePages(
  status: Task["status"],
  source: { readonly member: Member; readonly person?: string | undefined },
  onPage: (
    tasks: readonly Task[],
    page: { readonly first: boolean; readonly status: Task["status"] },
  ) => void,
) {
  const [reading, setReading] = useState<Reading>({ is: "idle" });
  const request = useLatestRequest();
  const read = async (cursor?: string): Promise<void> => {
    if (!cursor) setReading({ is: "loading" });
    const answer = await request(() =>
      listTasks({
        ...(cursor ? { cursor } : {}),
        limit: PAGE_SIZE,
        ...(source.person ? { personId: source.person } : {}),
        status,
      }, source.member.workspaceId)
    );
    if (!answer) return;
    if (answer.data) {
      onPage(answer.data.items, { first: !cursor, status });
      setReading({ cursor: answer.data.nextCursor, is: "ready" });
    } else if (answer.problem?.code === "task_cursor_stale") {
      // The task the next page follows was changed since; the list has moved.
      await read();
    } else setReading({ cursor, is: "failed" });
  };
  return { ...reading, read };
}

interface TaskListsProps {
  readonly member: Member;
  readonly person: PersonChoice | undefined;
  readonly showDone: boolean;
}

function TaskLists({ member, person, showDone }: TaskListsProps) {
  const [listed, setListed] = useState<readonly Listed[]>([]);
  const [editing, setEditing] = useState<Task | undefined>();
  const [TaskDialog, askForDialog] = useOnDemand(async () =>
    (await import("./task-dialog.tsx")).TaskDialog
  );
  const [said, setSaid] = useState("");
  const id = useId();
  const today = todayOf(member);
  const source = { member, person: person?.id };
  const onPage: Parameters<typeof usePages>[2] = (tasks, page) =>
    setListed((current) => withPage(current, tasks, page));
  const open = usePages("open", source, onPage);
  const completed = usePages("completed", source, onPage);
  const cancelled = usePages("cancelled", source, onPage);

  const start = useEffectEvent(() => void open.read());
  useEffect(() => start(), []);

  const arranged = useRef(false);
  const arrange = useEffectEvent(() => {
    // A press on "Show done" puts what was ticked meanwhile where it belongs.
    if (arranged.current) setListed(rearranged);
    arranged.current = true;
    if (!showDone) return;
    void completed.read();
    void cancelled.read();
  });
  useEffect(() => arrange(), [showDone]);

  useWindowEvents([TASK_CHANGED_EVENT], (event) => {
    const task = (event as CustomEvent<Task | undefined>).detail;
    if (!task) return void open.read();
    // Someone else's is not shown here, so a message has to say it was saved.
    if (person && task.person?.id !== person.id) return;
    event.preventDefault();
    setListed((current) => withTask(current, task));
    setSaid(`Added: ${task.title}`);
  });

  // An edited task may stand in another group now, or be gone, and what had
  // the focus with it.
  const edited = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!editing && edited.current) {
      document.getElementById(titleId(edited.current))?.focus();
    }
    edited.current = editing?.id;
  }, [editing]);

  const saved = (task: Task) =>
    setListed((current) =>
      person && task.person?.id !== person.id
        ? withoutTask(current, task.id)
        : withTask(current, task)
    );
  const row = (entry: Listed) => (
    <TaskRow
      entry={entry}
      key={entry.task.id}
      member={member}
      onChange={saved}
      onOpen={(task) => {
        askForDialog();
        setEditing(task);
      }}
      today={today}
    />
  );
  const groups = taskGroups(listed, today, member.effectiveTimezone);
  const done = listed.filter(({ finished }) => finished);
  const doneReads = [completed, cancelled];
  const doneIs = (is: Reading["is"]) =>
    doneReads.some((read) => read.is === is);
  const more = doneReads.filter(({ cursor }) => cursor);

  return (
    <>
      <div id={`${id}-open`}>
        {groups.map(({ entries, id: group }) => (
          <section
            aria-labelledby={`${id}-${group}`}
            className="task-group"
            key={group}
          >
            <h2 id={`${id}-${group}`}>
              <span className={group === "today" ? "mark" : undefined}>
                {GROUP_NAMES[group]}
              </span>
            </h2>
            <ul>{entries.map(row)}</ul>
          </section>
        ))}
        {groups.length === 0 && open.is === "ready"
          ? (
            <p className="quiet task-empty">
              {person
                ? `Nothing to do for ${person.name}.`
                : "Nothing to do. What you promised someone, or don’t want to forget, goes here."}
            </p>
          )
          : null}
      </div>
      {open.is === "loading" && groups.length === 0
        ? (
          <div className="task-group">
            <Loading lines={6} />
          </div>
        )
        : null}
      {open.is === "failed"
        ? (
          <div className="task-group">
            <Failed onRetry={() => void open.read(open.cursor)}>
              {open.cursor
                ? "The next tasks didn’t load."
                : "Your tasks didn’t load."}
            </Failed>
          </div>
        )
        : null}
      <LoadMore
        controls={`${id}-open`}
        cursor={open.is === "ready" ? open.cursor : undefined}
        label="Load more tasks"
        list="tasks"
        onLoad={open.read}
      />
      {showDone
        ? (
          <section aria-labelledby={`${id}-done`} className="task-group">
            <h2 id={`${id}-done`}>Done</h2>
            <ul id={`${id}-done-list`}>{done.map(row)}</ul>
            {doneIs("failed")
              ? (
                <Failed
                  onRetry={() =>
                    doneReads.forEach((read) =>
                      read.is === "failed" && void read.read(read.cursor)
                    )}
                >
                  The done tasks didn’t load.
                </Failed>
              )
              : done.length > 0
              ? null
              : doneIs("loading")
              ? <Loading />
              : <p className="quiet task-empty">Nothing is done yet.</p>}
            <LoadMore
              controls={`${id}-done-list`}
              cursor={doneIs("failed") ? undefined : more[0]?.cursor}
              label="Load more done tasks"
              list="done-tasks"
              onLoad={() =>
                Promise.all(more.map((read) => read.read(read.cursor)))}
            />
          </section>
        )
        : null}
      <p className="sr-only" role="status">{said}</p>
      {editing && TaskDialog
        ? (
          <TaskDialog
            key={editing.id}
            member={member}
            onClose={() => setEditing(undefined)}
            onDeleted={(taskId) => {
              setEditing(undefined);
              setListed((current) => withoutTask(current, taskId));
              setSaid("Task deleted.");
              // Its row, where the focus would return to, is gone.
              document.getElementById("main-content")?.focus();
            }}
            onSaved={(task) => {
              setEditing(undefined);
              saved(task);
            }}
            task={editing}
          />
        )
        : null}
    </>
  );
}

function TaskRow(
  props: {
    readonly entry: Listed;
    readonly member: Member;
    readonly onChange: (task: Task) => void;
    readonly onOpen: (task: Task) => void;
    readonly today: string;
  },
) {
  const { entry, member } = props;
  const { task } = entry;
  const done = task.status !== "open";
  const when = taskWhen(entry, props.today, member);
  return (
    <li className="item task-row" {...(done ? { "data-done": "" } : {})}>
      <TaskTick
        disabled={isHeld(task)}
        done={done}
        id={task.id}
        onChange={props.onChange}
        title={task.title}
        workspaceId={member.workspaceId}
      />
      <div className="task-what">
        <button
          aria-haspopup="dialog"
          className="item-title task-open"
          id={titleId(task.id)}
          onClick={() => props.onOpen(task)}
          type="button"
        >
          {task.title}
        </button>
        {task.description
          ? <p className="row-note task-note">{task.description}</p>
          : null}
      </div>
      {task.person ? <TaskWho person={task.person} /> : null}
      {when
        ? (
          <time
            className={when.late ? "item-when late" : "item-when"}
            dateTime={when.instant}
            title={exactTime(when.instant, member)}
          >
            {when.words}
            {when.time ? <small>{when.time}</small> : null}
          </time>
        )
        : null}
    </li>
  );
}

function TaskWho({ person }: { readonly person: TaskPerson }) {
  if (person.unavailable) {
    return <span className="item-who task-who">{DELETED_PERSON}</span>;
  }
  return (
    <a className="item-who task-who" href={`/app/people/${person.id}`}>
      <Avatar
        avatar={person.avatar}
        className="size-6 text-[.5625rem]"
        initials={nameInitials(person.name)}
      />
      <span>
        {person.name}
        {person.archived ? " (archived)" : ""}
      </span>
    </a>
  );
}

/**
 * Puts the page into the frame its static lines hold, once it is known who is
 * reading. Without a session the shell shows its own message instead.
 */
export async function mountTasksPage(): Promise<() => void> {
  const root = document.querySelector<HTMLElement>("[data-tasks]");
  const member = root ? await loadMember() : undefined;
  if (!root || !member) return () => undefined;
  return mountIsland(root, TASKS_PAGE_ISLAND, <TasksPage member={member} />);
}
