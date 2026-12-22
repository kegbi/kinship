/**
 * Writing down one contact: a note, a call, a message, or a meeting. The Add
 * dialog and the field above a person's history are both this form; on a
 * person's page the person is given, so only a meeting asks who else came.
 */

import {
  type KeyboardEvent,
  type SubmitEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  createTask,
  type Interaction,
  recordInteraction,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { settle, takeFocus, useSaveOnce } from "../../islands/core/index.ts";
import { addIcon, starIcon } from "../../lib/icons.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import { wallClock } from "../../lib/when.ts";
import { ChoicePicker, drawPerson } from "./choice-picker.tsx";
import {
  type ContactDraft,
  contactInput,
  DRAFT_PROBLEMS,
  type DraftProblem,
  draftProblem,
  newDraft,
  peopleLimit,
  type PersonChoice,
  withKind,
} from "./contact-draft.ts";
import { type Due, dueInstant } from "./due.ts";
import { DueRow } from "./due-row.tsx";
import {
  announce,
  CONTACT_CHANGED_EVENT,
  TASK_CHANGED_EVENT,
} from "./events.ts";
import { ChoiceChip, FormRow } from "./form-row.tsx";
import { CONTACT_KINDS, KIND_ICONS, KIND_NAMES } from "./kinds.ts";
import type { ContactKind } from "./openers.ts";
import {
  type ContactOptions,
  contactOptions,
  findChannels,
  findOptions,
  findPeople,
} from "./options.ts";
import type { TaskStart } from "./task-form.tsx";

const PROMPTS: Readonly<Record<ContactKind, string>> = {
  activity: "What did you do?",
  call: "What did you talk about?",
  conversation: "What was it about?",
  note: "What do you want to remember?",
};

export interface ContactFormProps {
  /** The person the page is about; they need no choosing. */
  readonly about?: PersonChoice | undefined;
  readonly member: Member;
  readonly onCancel: () => void;
  readonly onDirty?: (dirty: boolean) => void;
  readonly onSaved: (record: Interaction) => void;
  /** The contact is saved, but the task that was to follow is not. */
  readonly onTaskFailed: (task: TaskStart) => void;
  readonly start?: {
    readonly kind?: ContactKind | undefined;
    readonly people?: readonly PersonChoice[] | undefined;
  };
}

export function ContactForm(props: ContactFormProps) {
  const { about, member, start } = props;
  const zone = member.effectiveTimezone;
  const [draft, setDraft] = useState<ContactDraft>(() =>
    newDraft(
      start?.kind ?? "note",
      start?.people ?? (about ? [about] : []),
    )
  );
  // Until they are here, everything is offered; most workspaces keep it all.
  const [options, setOptions] = useState<ContactOptions | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void contactOptions(member.workspaceId).then((loaded) => {
      if (!live || !loaded) return;
      setOptions(loaded);
      // The kind it opened with may be one the workspace turned off.
      setDraft((current) =>
        loaded.kinds.includes(current.kind)
          ? current
          : withKind(current, loaded.kinds[0] ?? "note")
      );
    });
    return () => {
      live = false;
    };
  }, [member.workspaceId]);
  const [task, setTask] = useState<
    { readonly due: Due | undefined; readonly title: string } | undefined
  >(undefined);
  const [missing, setMissing] = useState<DraftProblem | undefined>(undefined);
  const saving = useSaveOnce<{ readonly record: Interaction }>();
  const hint = useId();
  const wordsField = useRef<HTMLTextAreaElement>(null);
  const whenField = useRef<HTMLInputElement>(null);
  // Who it is about is known, or there is nobody to choose: the words come next.
  const [startsWithWords] = useState(
    !about || Boolean(start?.people?.length),
  );
  useLayoutEffect(() => {
    if (startsWithWords) wordsField.current?.focus();
  }, [startsWithWords]);
  const dated = draft.when.is === "date";
  useLayoutEffect(() => {
    if (dated) whenField.current?.focus();
  }, [dated]);
  const locked = saving.locked;

  const { kind } = draft;
  const kinds = options?.kinds ?? CONTACT_KINDS;

  const edit = (patch: Partial<ContactDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setMissing(undefined);
    props.onDirty?.(true);
  };

  const editTask = (next: typeof task) => {
    setTask(next);
    setMissing(undefined);
    props.onDirty?.(true);
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = draftProblem(draft, zone) ??
      // The day alone would be dropped without a word.
      (task?.due && !task.title.trim() ? "task" : undefined);
    if (problem && !locked) {
      setMissing(problem);
      if (problem === "task") {
        event.currentTarget.querySelector<HTMLInputElement>(".follow-up input")
          ?.focus();
      }
      if (problem === "words") wordsField.current?.focus();
      if (problem === "when") whenField.current?.focus();
      return;
    }
    const created = await saving.save((requestId) => {
      const input = contactInput(draft, requestId, zone);
      return () => recordInteraction(input, member.workspaceId);
    });
    if (!created) return;
    announce(CONTACT_CHANGED_EVENT, created.record, "Saved.");
    const title = task?.title.trim();
    if (title) {
      const person = draft.people[0];
      const dueAt = dueInstant(task?.due, zone);
      const answer = await settle(() =>
        createTask({
          ...(dueAt ? { dueAt } : {}),
          ...(person ? { personId: person.id } : {}),
          requestId: crypto.randomUUID(),
          title,
        }, member.workspaceId)
      );
      if (answer.status !== "ready") {
        props.onTaskFailed({ due: task?.due, person, title });
        return;
      }
      globalThis.dispatchEvent(new CustomEvent(TASK_CHANGED_EVENT));
    }
    props.onSaved(created.record);
  };

  const saveKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.closest("form")?.requestSubmit();
    }
  };

  if (kinds.length === 0) {
    return (
      <p className="quiet">
        Notes, calls, messages, and meetings are turned off in this workspace.
      </p>
    );
  }
  const problem = missing ? DRAFT_PROBLEMS[missing] : saving.problem;
  const askWho = !about || kind === "activity";
  return (
    <form
      aria-busy={saving.busy || undefined}
      className="contact-form"
      method="post"
      noValidate
      onSubmit={submit}
    >
      <fieldset className="segments" disabled={locked}>
        <legend className="sr-only">What was it?</legend>
        {kinds.map((option) => (
          <label key={option}>
            <input
              checked={option === kind}
              className="sr-only"
              name="kind"
              onChange={() => {
                setDraft((current) => withKind(current, option));
                setMissing(undefined);
              }}
              type="radio"
              value={option}
            />
            <Icon path={KIND_ICONS[option]} />
            {KIND_NAMES[option]}
          </label>
        ))}
      </fieldset>
      {askWho
        ? (
          <FormRow label="With">
            <ChoicePicker
              addLabel={draft.people.length ? "Add someone" : "Choose who"}
              chosen={draft.people}
              disabled={locked}
              draw={drawPerson}
              emptyText="Nobody by that name."
              find={findPeople(member)}
              limit={peopleLimit(kind)}
              onChange={(people) => edit({ people })}
            />
          </FormRow>
        )
        : null}
      {kind === "call" || kind === "conversation"
        ? (
          <FormRow label="Who">
            <ChoiceChip
              disabled={locked}
              on={!draft.fromThem}
              onChoose={() => edit({ fromThem: false })}
            >
              {kind === "call" ? "I called" : "I wrote"}
            </ChoiceChip>
            <ChoiceChip
              disabled={locked}
              on={draft.fromThem}
              onChoose={() => edit({ fromThem: true })}
            >
              {kind === "call" ? "They called" : "They wrote"}
            </ChoiceChip>
          </FormRow>
        )
        : null}
      {kind === "note" ? null : (
        <FormRow label="When">
          {(["now", "yesterday"] as const).map((is) => (
            <ChoiceChip
              disabled={locked}
              key={is}
              on={draft.when.is === is}
              onChoose={() => edit({ when: { is } })}
            >
              {is === "now" ? "Now" : "Yesterday"}
            </ChoiceChip>
          ))}
          {draft.when.is === "date"
            ? (
              <input
                aria-label="Day and time"
                className="choice-field"
                disabled={locked}
                max={wallClock(new Date(), zone)}
                onChange={(event) =>
                  edit({ when: { at: event.currentTarget.value, is: "date" } })}
                ref={whenField}
                type="datetime-local"
                value={draft.when.at}
              />
            )
            : (
              <ChoiceChip
                disabled={locked}
                on={false}
                onChoose={() =>
                  edit({
                    when: { at: wallClock(new Date(), zone), is: "date" },
                  })}
              >
                Pick a date
              </ChoiceChip>
            )}
        </FormRow>
      )}
      <textarea
        aria-describedby={hint}
        aria-label={PROMPTS[kind]}
        className="contact-words"
        disabled={locked}
        maxLength={10_000}
        name="words"
        onChange={(event) => edit({ words: event.currentTarget.value })}
        onKeyDown={saveKey}
        placeholder={PROMPTS[kind]}
        ref={wordsField}
        value={draft.words}
      />
      <Extras
        draft={draft}
        edit={edit}
        kind={kind}
        locked={locked}
        member={member}
        onTask={() => setTask({ due: undefined, title: "" })}
        options={options}
        task={task !== undefined}
      />
      {task
        ? (
          <div className="follow-up">
            <label>
              Follow-up task
              <input
                disabled={locked}
                maxLength={500}
                onChange={(event) =>
                  editTask({ ...task, title: event.currentTarget.value })}
                placeholder="What comes next?"
                ref={takeFocus}
                value={task.title}
              />
            </label>
            <DueRow
              disabled={locked}
              onChange={(due) => editTask({ ...task, due })}
              today={todayOf(member)}
              value={task.due}
            />
          </div>
        )
        : null}
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div className="dialog-actions">
        <span className="hint contact-hint" id={hint}>
          The first line becomes the title.
        </span>
        <Button
          disabled={saving.busy}
          onClick={props.onCancel}
          variant="ghost"
        >
          Cancel
        </Button>
        <Button disabled={saving.busy} type="submit">
          {saving.locked && !saving.busy ? "Try again" : "Save"}
        </Button>
      </div>
    </form>
  );
}

interface ExtrasProps {
  readonly draft: ContactDraft;
  readonly edit: (patch: Partial<ContactDraft>) => void;
  readonly kind: ContactKind;
  readonly locked: boolean;
  readonly member: Member;
  readonly onTask: () => void;
  readonly options: ContactOptions | undefined;
  readonly task: boolean;
}

/** What a contact can also have; none of it is asked for. */
function Extras(props: ExtrasProps) {
  const { draft, edit, kind, locked, member, options } = props;
  // A list with nothing in it is not worth asking about.
  const has = (list: "categories" | "channels" | "feelings") =>
    !options || options[list].length > 0;
  return (
    <div className="contact-extras">
      {(kind === "call" || kind === "activity") && has("feelings")
        ? (
          <ChoicePicker
            addLabel="Feeling"
            chosen={draft.feelings}
            disabled={locked}
            emptyText="No feeling by that name."
            find={findOptions(member, "feelings")}
            limit={20}
            onChange={(feelings) => edit({ feelings })}
          />
        )
        : null}
      {kind === "activity" && has("categories")
        ? (
          <ChoicePicker
            addLabel="Category"
            chosen={draft.category ? [draft.category] : []}
            disabled={locked}
            emptyText="No category by that name."
            find={findOptions(member, "categories")}
            limit={1}
            onChange={([category]) => edit({ category })}
          />
        )
        : null}
      {kind === "conversation" && has("channels")
        ? (
          <ChoicePicker
            addLabel="Sent with"
            chosen={draft.channel ? [draft.channel] : []}
            disabled={locked}
            emptyText="Nothing by that name."
            find={findChannels(member)}
            limit={1}
            onChange={([channel]) => edit({ channel })}
          />
        )
        : null}
      {kind === "note"
        ? (
          <button
            aria-pressed={draft.pinned}
            className="add-more"
            disabled={locked}
            onClick={() => edit({ pinned: !draft.pinned })}
            title="Keeps it at the top of their page and on Today"
            type="button"
          >
            <Icon
              className={draft.pinned ? "icon-filled" : ""}
              path={starIcon}
            />
            {draft.pinned ? "Pinned" : "Pin"}
          </button>
        )
        : null}
      {props.task ? null : (
        <button
          className="add-more"
          disabled={locked}
          onClick={props.onTask}
          type="button"
        >
          <Icon path={addIcon} />
          Follow-up task
        </button>
      )}
    </div>
  );
}
