/**
 * The line that adds a task: what, and beside it for whom and by when. Enter
 * saves it and the line is ready for the next one. The saved task is
 * announced like one from the Add dialog, so the list below hears of both in
 * the same way.
 */

import { type SubmitEvent, useRef, useState } from "react";
import {
  createTask,
  type Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { useSaveOnce } from "../../islands/core/index.ts";
import { useUnsavedGuard } from "../../islands/core/unsaved.ts";
import { addIcon, bellIcon, peopleIcon } from "../../lib/icons.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import { nameInitials } from "../../lib/person-name.ts";
import { clockTime, dayHead } from "../../lib/when.ts";
import type { PersonChoice } from "../add/contact-draft.ts";
import { type Due, dueInstant } from "../add/due.ts";
import { announce, TASK_CHANGED_EVENT } from "../add/events.ts";
import { OnDemandMenu } from "../../components/ui/on-demand-menu.tsx";

export interface TaskAddProps {
  readonly member: Member;
  /** Whose tasks the page shows; a new one is for them unless told. */
  readonly person: PersonChoice | undefined;
}

export function TaskAdd({ member, person }: TaskAddProps) {
  const [title, setTitle] = useState("");
  // `null` is nobody on purpose, also while the page shows one person's tasks.
  const [chosen, setChosen] = useState<PersonChoice | null | undefined>();
  const [due, setDue] = useState<Due | undefined>();
  const field = useRef<HTMLInputElement>(null);
  const unsaved = useRef(false);
  const saving = useSaveOnce<{ readonly task: Task }>();
  useUnsavedGuard(unsaved);
  const who = chosen === undefined ? person : chosen ?? undefined;
  const today = todayOf(member);
  const dueAt = dueInstant(due, member.effectiveTimezone);
  const dueWords = due
    ? `${dayHead(due.day, today, member.locale)}${
      due.time && dueAt ? `, ${clockTime(dueAt, member)}` : ""
    }`
    : "Due";

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    field.current?.focus();
    if (!title.trim()) return;
    const created = await saving.save((requestId) => {
      const input = {
        ...(dueAt ? { dueAt } : {}),
        ...(who ? { personId: who.id } : {}),
        requestId,
        title: title.trim(),
      };
      return () => createTask(input, member.workspaceId);
    });
    if (!created) return;
    unsaved.current = false;
    setTitle("");
    setChosen(undefined);
    setDue(undefined);
    announce(TASK_CHANGED_EVENT, created.task, "Task added.");
  };

  return (
    <form
      aria-busy={saving.busy || undefined}
      className="task-add"
      method="post"
      noValidate
      onSubmit={submit}
    >
      <div className="task-add-line">
        <Icon path={addIcon} />
        <input
          aria-label="Add a task"
          autoComplete="off"
          maxLength={500}
          name="title"
          onChange={(event) => {
            setTitle(event.currentTarget.value);
            unsaved.current = event.currentTarget.value.trim() !== "";
          }}
          placeholder="Add a task"
          // Not disabled while it saves: that would take the focus away.
          readOnly={saving.locked}
          ref={field}
          value={title}
        />
        <div className="task-add-more">
          <OnDemandMenu
            aria-label={who ? `For ${who.name}` : "Person"}
            className="add-more"
            disabled={saving.locked}
            load={async () => (await import("./person-menu.tsx")).PersonMenu}
            menu={{
              any: "Nobody",
              finalFocus: field,
              label: "Who is it for?",
              member,
              onChange: (next) => setChosen(next ?? null),
              value: who,
            }}
            opens="list"
          >
            {who
              ? (
                <Avatar
                  avatar={who.avatar}
                  className="size-5 text-[.5rem]"
                  initials={nameInitials(who.name)}
                />
              )
              : <Icon path={peopleIcon} />}
            <span>{who?.name ?? "Person"}</span>
          </OnDemandMenu>
          <OnDemandMenu
            aria-label={due ? `Due ${dueWords}` : "Due"}
            className="add-more"
            disabled={saving.locked}
            load={async () => (await import("./due-menu.tsx")).DueMenu}
            menu={{ finalFocus: field, onChange: setDue, today, value: due }}
            opens="panel"
          >
            <Icon path={bellIcon} />
            <span>{dueWords}</span>
          </OnDemandMenu>
          {title.trim()
            ? (
              <Button disabled={saving.busy} size="small" type="submit">
                {saving.locked && !saving.busy ? "Try again" : "Add"}
              </Button>
            )
            : null}
        </div>
      </div>
      {saving.problem
        ? <p className="problem mt-2" role="alert">{saving.problem}</p>
        : null}
    </form>
  );
}
