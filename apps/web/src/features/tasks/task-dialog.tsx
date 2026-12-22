/**
 * Changing a task, wherever it is shown: what, for whom, by when, and the
 * details; dropping it, opening it again, or deleting it. A list that knows
 * only the task's id may pass just that, and the dialog opens once the rest is
 * read. While its person is archived, a task can be read but not changed.
 */

import {
  type MouseEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  changeTask,
  deleteTask,
  getTask,
  type Task,
  type TaskChangeInput,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Dialog, DialogContent, DialogHead } from "@/components/ui/dialog.tsx";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import {
  settle,
  type Settled,
  toast,
  UNSURE,
  useApi,
} from "../../islands/core/index.ts";
import { addIcon, closeIcon, tasksIcon } from "../../lib/icons.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import { DELETED_PERSON } from "../../lib/person-name.ts";
import { exactTime } from "../../lib/when.ts";
import { ChoicePicker, drawPerson } from "../add/choice-picker.tsx";
import type { PersonChoice } from "../add/contact-draft.ts";
import { dueOf } from "../add/due.ts";
import { DueRow } from "../add/due-row.tsx";
import { FormRow } from "../add/form-row.tsx";
import { findPeople } from "../add/options.ts";
import { isHeld, taskChange } from "./task-list.ts";

export interface TaskDialogProps {
  readonly member: Member;
  readonly onClose: () => void;
  readonly onDeleted: (taskId: string) => void;
  /** The task as the server saved it. */
  readonly onSaved: (task: Task) => void;
  readonly task: Pick<Task, "id"> | Task;
}

type OpenedProps = TaskDialogProps & { readonly task: Task };

export function TaskDialog(props: TaskDialogProps) {
  const { task } = props;
  return "updatedAt" in task
    ? <TaskOpened {...props} task={task} />
    : <TaskToRead {...props} />;
}

function TaskToRead(props: TaskDialogProps) {
  const { member: { workspaceId }, task: { id } } = props;
  const { data, status } = useApi(
    useCallback(() => getTask(id, workspaceId), [id, workspaceId]),
  );
  const failed = status === "problem" || status === "unavailable";
  const giveUp = useEffectEvent(() => {
    toast("That task didn’t open. Try again.", "error");
    props.onClose();
  });
  useEffect(() => {
    if (failed) giveUp();
  }, [failed]);
  return data ? <TaskOpened {...props} task={data.task} /> : null;
}

function TaskOpened(props: OpenedProps) {
  return isHeld(props.task)
    ? <TaskReading {...props} />
    : <TaskEditing {...props} />;
}

function TaskEditing(props: OpenedProps) {
  const { member, task } = props;
  const zone = member.effectiveTimezone;
  const [person, setPerson] = useState<PersonChoice | undefined>(
    task.person?.unavailable
      ? { id: task.person.id, name: DELETED_PERSON }
      : task.person,
  );
  const [due, setDue] = useState(() => dueOf(task.dueAt, zone));
  const [detailed, setDetailed] = useState(Boolean(task.description));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const revision = useRef(task.updatedAt);
  const titleField = useRef<HTMLInputElement>(null);
  const detailsField = useRef<HTMLTextAreaElement>(null);

  /** Says why it did not go through; what was typed stays as it is. */
  const refused = async (answer: Settled<unknown>) => {
    if (answer.problem?.code === "task_stale") {
      const now = await settle(() => getTask(task.id, member.workspaceId));
      if (now.data) revision.current = now.data.task.updatedAt;
      setProblem(
        "This task was changed somewhere else meanwhile. Press again to go ahead with yours.",
      );
    } else if (answer.problem?.code === "archived_write_rejected") {
      setProblem("They are archived. Restore them, or choose someone else.");
    } else setProblem(answer.problem?.detail ?? UNSURE);
    setBusy(false);
  };

  const save = async (fields: FormData, status?: TaskChangeInput["status"]) => {
    const title = String(fields.get("title") ?? "");
    if (!title.trim()) {
      setProblem("Say what needs doing.");
      titleField.current?.focus();
      return;
    }
    const details = String(fields.get("description") ?? "");
    const change = {
      ...taskChange(task, { details, due, person, title }, zone),
      ...(status ? { status } : {}),
    };
    if (Object.keys(change).length === 0) return props.onClose();
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      changeTask(
        task.id,
        { ...change, expectedUpdatedAt: revision.current },
        member.workspaceId,
      )
    );
    if (answer.data) props.onSaved(answer.data.task);
    else await refused(answer);
  };

  /** Drops or reopens it, together with whatever else was changed. */
  const saveAs = (
    status: "cancelled" | "open",
    { currentTarget }: MouseEvent<HTMLButtonElement>,
  ) => save(new FormData(currentTarget.form!), status);

  const remove = async () => {
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      deleteTask(task.id, revision.current, member.workspaceId)
    );
    if (answer.data || answer.problem?.status === 404) {
      props.onDeleted(task.id);
    } else await refused(answer);
  };

  return (
    <FormDialog
      busy={busy}
      dirty={dirty}
      onClose={props.onClose}
      onSave={(fields) => void save(fields)}
      problem={problem}
      remove={{
        detail: "This can’t be undone.",
        label: "Delete task",
        onRemove: () => void remove(),
        question: `Delete “${task.title}”?`,
      }}
      title="Edit task"
    >
      <label>
        What needs doing?
        <input
          defaultValue={task.title}
          maxLength={500}
          name="title"
          readOnly={busy}
          ref={titleField}
        />
      </label>
      <FormRow label="For">
        <ChoicePicker
          addLabel="Choose who"
          chosen={person ? [person] : []}
          disabled={busy}
          draw={drawPerson}
          emptyText="Nobody by that name."
          find={findPeople(member)}
          limit={1}
          onChange={([next]) => {
            setPerson(next);
            setDirty(true);
          }}
        />
      </FormRow>
      <DueRow
        disabled={busy}
        onChange={(next) => {
          setDue(next);
          setDirty(true);
        }}
        today={todayOf(member)}
        value={due}
      />
      {detailed
        ? (
          <label>
            Details
            <textarea
              defaultValue={task.description}
              maxLength={10_000}
              name="description"
              readOnly={busy}
              ref={detailsField}
              rows={3}
            />
          </label>
        )
        : null}
      <div className="contact-extras">
        {detailed ? null : (
          <button
            className="add-more"
            disabled={busy}
            onClick={() => {
              flushSync(() => setDetailed(true));
              detailsField.current?.focus();
            }}
            type="button"
          >
            <Icon path={addIcon} />
            Details
          </button>
        )}
        {task.status === "open"
          ? (
            <button
              className="add-more"
              disabled={busy}
              onClick={(event) => void saveAs("cancelled", event)}
              type="button"
            >
              <Icon path={closeIcon} />
              Won’t do
            </button>
          )
          : (
            <button
              className="add-more"
              disabled={busy}
              onClick={(event) => void saveAs("open", event)}
              type="button"
            >
              <Icon path={tasksIcon} />
              Open again
            </button>
          )}
      </div>
    </FormDialog>
  );
}

/** A task that only stands here: its person has to come back first. */
function TaskReading({ member, onClose, task }: OpenedProps) {
  const { person } = task;
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open
    >
      <DialogContent>
        <DialogHead title={task.title} />
        <div className="form">
          {task.description
            ? <p className="whitespace-pre-line">{task.description}</p>
            : null}
          {task.dueAt
            ? <p className="quiet">Due {exactTime(task.dueAt, member)}</p>
            : null}
          <p className="hint">
            <a href={`/app/people/${person!.id}`}>{person!.name}</a>{" "}
            is archived. Restore them to change this.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
