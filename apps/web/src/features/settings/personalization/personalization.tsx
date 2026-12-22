/**
 * "Lists and labels": the lists a workspace keeps, one at a time. The chips
 * are links, so each list has an address, but pressing one only swaps the
 * list. An entry is renamed, moved, and turned off where it stands, and the
 * last line adds one. What was typed and not saved is asked about before it
 * goes.
 */

import {
  type MouseEvent,
  type SubmitEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  type ApiResult,
  createPersonalizationEntry,
  deletePersonalizationEntry,
  listPersonalizationEntries,
  type PersonalizationEntry,
  type PersonalizationSection,
  updatePersonalizationEntry,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Actions } from "@/components/ui/actions.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  type ApiState,
  mountIsland,
  settle,
  useDocumentEvent,
  useLatestRequest,
} from "../../../islands/core/index.ts";
import { addIcon, gripIcon } from "../../../lib/icons.ts";
import { useOnDemand } from "../../../islands/core/on-demand.ts";
import { resolveSettingsContext } from "../shared/context.ts";
import { focusRow, useUnsavedGuard } from "../shared/hooks.ts";
import { dragRow } from "./drag.ts";
import {
  inOrder,
  isTagsSection,
  KINDS,
  lastPlace,
  nameOf,
  newPlaces,
  refusal,
  TAGS_SECTION,
  usage,
  type Values,
  valuesOf,
  withTags,
} from "./personalization.ts";
import {
  LIST_SECTIONS,
  type ListSection,
  sectionFrom,
  sectionHref,
} from "./sections.ts";

export const PERSONALIZATION_ISLAND = "settings-personalization";

const DISCARD = "What you typed isn’t saved yet. Discard it?";

/** Whether a field says something else than what is saved. */
function unsaved(page: HTMLElement | null): boolean {
  return Array.from(
    page?.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "form :is(input, select)",
    ) ?? [],
  ).some((field) =>
    field instanceof HTMLSelectElement
      ? field.selectedOptions[0]?.defaultSelected === false
      : field.value !== field.defaultValue
  );
}

export function Personalization() {
  const [section, setSection] = useState(() =>
    sectionFrom(globalThis.location.search)
  );
  const leaving = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const dirty = () => !leaving.current && unsaved(page.current);
  useUnsavedGuard({
    confirmMessage: DISCARD,
    dirty,
    onDiscard: () => {
      leaving.current = true;
    },
  });

  /** Shows another list, unless the reader would rather keep their words. */
  const show = (next: ListSection): boolean => {
    if (dirty() && !globalThis.confirm(DISCARD)) return false;
    setSection(next);
    return true;
  };
  const wentBack = useEffectEvent(() => {
    const next = sectionFrom(globalThis.location.search);
    if (next !== section && !show(next)) {
      globalThis.history.pushState(null, "", sectionHref(section));
    }
  });
  useEffect(() => {
    const listener = () => wentBack();
    globalThis.addEventListener("popstate", listener);
    return () => globalThis.removeEventListener("popstate", listener);
  }, []);

  const press = (event: MouseEvent, next: ListSection) => {
    // A new tab or window is the browser's to open.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (next !== section && show(next)) {
      globalThis.history.pushState(null, "", sectionHref(next));
    }
  };

  return (
    <div ref={page}>
      <nav aria-label="Lists" className="choices list-chips">
        {LIST_SECTIONS.map((each) => (
          <a
            aria-current={each === section ? "true" : undefined}
            className="chip"
            href={sectionHref(each)}
            key={each.id}
            onClick={(event) => press(event, each)}
          >
            {each.label}
          </a>
        ))}
      </nav>
      <p className="quiet mb-3">{section.text}</p>
      <List key={section.id} section={section} />
    </div>
  );
}

interface Listed {
  readonly entries: readonly PersonalizationEntry[];
  /** The same for everyone, so there is nothing to change. */
  readonly readOnly: boolean;
  readonly workspaceId: string;
}

function List({ section }: { readonly section: ListSection }) {
  const [{ data, status }, setState] = useState<ApiState<Listed>>({
    status: "loading",
  });
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<string | undefined>();
  /** The order a move asked for, until the server has it too. */
  const [order, setOrder] = useState<readonly string[] | undefined>();
  const [said, setSaid] = useState("");
  const [DeleteEntry, loadDeleteEntry] = useOnDemand(async () =>
    (await import("./delete-entry.tsx")).DeleteEntry
  );
  const add = useRef<HTMLButtonElement>(null);
  const rows = useRef<HTMLUListElement>(null);
  const latest = useRef<Listed | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const ask = useLatestRequest();

  const load = useCallback(() =>
    ask(async (): Promise<ApiResult<Listed>> => {
      const context = await resolveSettingsContext();
      if (!context) throw new Error("No session answered.");
      const { workspaceId } = context;
      const listed = await listPersonalizationEntries(section.id, workspaceId);
      if (!listed.ok) return listed;
      const { entries, readOnly } = listed.value;
      return {
        ok: true,
        value: {
          entries: section.id === "profile-modules"
            ? withTags(entries)
            : entries,
          readOnly,
          workspaceId,
        },
      };
    }).then((answer) => {
      if (!answer) return;
      if (answer.data) latest.current = answer.data;
      // What is on the screen stays there when it cannot be read again.
      setState((shown) => ({ ...shown, ...answer }));
    }), [ask, section.id]);
  useEffect(() => void load(), [load]);

  const retry = () => {
    setState((shown) => ({ ...shown, status: "loading" }));
    void load();
  };
  if (!data) {
    return status === "loading"
      ? <Loading lines={6} />
      : <Failed onRetry={retry}>This list could not be loaded.</Failed>;
  }

  const { workspaceId } = data;
  const entries = order ? inOrder(data.entries, order) : data.entries;

  /**
   * Makes one change after the ones before it and reads the list again.
   * Answers why it was not made, or nothing.
   */
  const change = (
    call: (now: Listed) => Promise<ApiResult<unknown>>,
    failed: string,
  ): Promise<string> => {
    waiting.current += 1;
    const made = queue.current.then(async () => {
      const answer = await settle(() => call(latest.current ?? data));
      waiting.current -= 1;
      await load();
      if (waiting.current === 0) setOrder(undefined);
      return answer.status === "ready" ? "" : refusal(answer.problem, failed);
    });
    queue.current = made;
    return made;
  };

  const save = async (entry: PersonalizationEntry, values: Values) => {
    const refused = await change(
      async ({ entries: now }) => {
        let saved = now.find(({ id }) => id === entry.id) ?? entry;
        if (saved === TAGS_SECTION) {
          const { name } = saved;
          const made = await createPersonalizationEntry(
            "profile-modules",
            { name },
            workspaceId,
          );
          if (!made.ok) return made;
          saved = made.value.entry;
        }
        return updatePersonalizationEntry(
          section.id,
          saved.id,
          { ...values, expectedUpdatedAt: saved.updatedAt } as Parameters<
            typeof updatePersonalizationEntry
          >[2],
          workspaceId,
        );
      },
      "It was not saved. Try again.",
    );
    if (!refused && "isActive" in values) {
      setSaid(`${nameOf(entry)} is ${values.isActive ? "on" : "off"}.`);
    }
    return refused;
  };

  const move = (from: number, to: number) => {
    const next = entries.map(({ id }) => id);
    next.splice(to, 0, ...next.splice(from, 1));
    flushSync(() => setOrder(next));
    setSaid(
      `${nameOf(entries[from]!)} is now ${to + 1} of ${entries.length}.`,
    );
    return change(async ({ entries: now }) => {
      for (const { id, sortOrder, updatedAt } of newPlaces(now, next)) {
        const placed = await updatePersonalizationEntry(
          section.id,
          id,
          { expectedUpdatedAt: updatedAt, sortOrder } as Parameters<
            typeof updatePersonalizationEntry
          >[2],
          workspaceId,
        );
        if (!placed.ok) return placed;
      }
      return { ok: true, value: undefined };
    }, "The new order was not saved. Try again.");
  };

  const create = async (values: Values) => {
    const refused = await change(
      ({ entries: now }) =>
        createPersonalizationEntry(
          section.id,
          { ...values, ...lastPlace(section.id, now) } as Parameters<
            typeof createPersonalizationEntry
          >[1],
          workspaceId,
        ),
      "It was not added. Try again.",
    );
    if (!refused) stopAdding();
    return refused;
  };
  const stopAdding = () => {
    flushSync(() => setAdding(false));
    add.current?.focus();
  };

  const remove = async (entry: PersonalizationEntry, instead?: string) => {
    const row = entries.indexOf(entry);
    const refused = await change(
      ({ entries: now }) =>
        deletePersonalizationEntry(
          section.id,
          entry.id,
          now.find(({ id }) => id === entry.id)?.updatedAt ?? entry.updatedAt,
          instead,
          workspaceId,
        ),
      "It was not deleted. Try again.",
    );
    if (refused) return refused;
    flushSync(() => {
      setAsking(undefined);
      setSaid(`${nameOf(entry)} was deleted.`);
    });
    if (entries.length > 1) focusRow(rows.current, row);
    else add.current?.focus();
    return "";
  };

  return (
    <>
      {status === "problem" || status === "unavailable"
        ? (
          <Failed onRetry={retry}>
            This list could not be read again, so it may be out of date.
          </Failed>
        )
        : null}
      {!data.readOnly
        ? (
          <ul aria-label={section.label} className="rows list-rows" ref={rows}>
            {entries.map((entry, index) => (
              <EntryRow
                count={entries.length}
                entry={entry}
                index={index}
                // One row before and after the server lists it, so it keeps
                // the focus.
                key={isTagsSection(entry) ? TAGS_SECTION.id : entry.id}
                onDelete={() => {
                  loadDeleteEntry();
                  setAsking(entry.id);
                }}
                onMove={move}
                onSave={(values) => save(entry, values)}
                section={section.id}
              />
            ))}
          </ul>
        )
        : (
          <ul aria-label={section.label} className="choices">
            {entries.map((entry) => (
              <li className="tag" key={entry.id}>
                {entry.name.replaceAll("_", " ")}
                {entry.referenceCount > 0
                  ? (
                    <span className="faint">
                      {usage(section.id, entry.referenceCount)?.toLowerCase()}
                    </span>
                  )
                  : null}
              </li>
            ))}
          </ul>
        )}
      {section.add && adding
        ? (
          <div className="list-new">
            <EntryForm
              label={section.add}
              onCancel={stopAdding}
              onSave={create}
              section={section.id}
              submit="Add"
            />
          </div>
        )
        : null}
      {section.add && !adding
        ? (
          <button
            className="list-add"
            onClick={() => setAdding(true)}
            ref={add}
            type="button"
          >
            <Icon path={addIcon} />
            {section.add}
          </button>
        )
        : null}
      <p className="sr-only" role="status">{said}</p>
      {DeleteEntry
        ? (
          <DeleteEntry
            entries={entries}
            entry={entries.find(({ id }) => id === asking)}
            onCancel={() => setAsking(undefined)}
            onDelete={remove}
            section={section.id}
          />
        )
        : null}
    </>
  );
}

function EntryRow(
  props: {
    readonly count: number;
    readonly entry: PersonalizationEntry;
    readonly index: number;
    readonly onDelete: () => void;
    readonly onMove: (from: number, to: number) => Promise<string>;
    readonly onSave: (values: Values) => Promise<string>;
    readonly section: PersonalizationSection;
  },
) {
  const { entry, index, section } = props;
  const { capabilities: can } = entry;
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState("");
  /** What a tick was just set to, until the server says the same. */
  const [wanted, setWanted] = useState<boolean | undefined>();
  const row = useRef<HTMLLIElement>(null);
  // Where a person's page shows a section, and by which name, is fixed: only
  // one that someone added here themself has more to it than its tick.
  const ticked = section === "profile-modules";
  const plain = ticked && (!can.delete || isTagsSection(entry));
  const sortable = can.reorder && !ticked;
  const name = nameOf(entry);
  const used = usage(section, entry.referenceCount);

  const act = async (made: Promise<string>) => {
    setProblem("");
    setProblem(await made);
  };
  const turn = async (isActive: boolean) => {
    setWanted(isActive);
    await act(props.onSave({ isActive }));
    setWanted(undefined);
  };
  const stopEditing = () => {
    flushSync(() => setEditing(false));
    row.current?.querySelector("button")?.focus();
  };

  return (
    <li ref={row}>
      {sortable
        ? (
          <span
            aria-hidden="true"
            className="list-grip"
            onPointerDown={(event) =>
              dragRow(
                event.currentTarget,
                event.nativeEvent,
                (from, to) => void act(props.onMove(from, to)),
              )}
          >
            <Icon path={gripIcon} />
          </span>
        )
        : null}
      {editing
        ? (
          <EntryForm
            entry={entry}
            label={`Edit ${name}`}
            onCancel={stopEditing}
            onSave={async (values) => {
              const refused = await props.onSave(values);
              if (!refused) stopEditing();
              return refused;
            }}
            section={section}
            submit="Save"
          />
        )
        : (
          <>
            <div className="row-main">
              {ticked
                ? (
                  <label className="row-title">
                    <input
                      checked={wanted ?? entry.isActive}
                      onChange={(event) => void turn(event.target.checked)}
                      type="checkbox"
                    />
                    {name}
                  </label>
                )
                : (
                  <p className="row-title">
                    {entry.forwardLabel ?? name}
                    {entry.forwardLabel && entry.forwardLabel !== name
                      ? (
                        <span className="quiet font-normal">
                          {" "}
                          / {entry.reverseLabel}
                        </span>
                      )
                      : null}
                    {entry.isDefault
                      ? <span className="tag ml-2">Default</span>
                      : null}
                    {entry.isActive
                      ? null
                      : <span className="tag ml-2">Off</span>}
                  </p>
                )}
              {problem
                ? <p className="field-problem" role="alert">{problem}</p>
                : null}
            </div>
            {used ? <span className="faint small">{used}</span> : null}
            {plain ? null : (
              <Actions
                label={`More for ${name}`}
                of={[
                  {
                    name: section === "contact-method-types" ||
                        section === "relationship-types" ||
                        section === "reminder-rules"
                      ? "Edit"
                      : "Rename",
                    onSelect: () => setEditing(true),
                  },
                  sortable && {
                    disabled: index === 0,
                    name: "Move up",
                    onSelect: () => void act(props.onMove(index, index - 1)),
                  },
                  sortable && {
                    disabled: index === props.count - 1,
                    name: "Move down",
                    onSelect: () => void act(props.onMove(index, index + 1)),
                  },
                  can.setDefault && !entry.isDefault && {
                    name: "Make it the default",
                    onSelect: () => void act(props.onSave({ isDefault: true })),
                  },
                  can.disable && !ticked && {
                    name: `Turn ${entry.isActive ? "off" : "on"}`,
                    onSelect: () => void turn(!entry.isActive),
                  },
                  can.delete && {
                    line: true,
                    name: "Delete",
                    onSelect: props.onDelete,
                    tone: "danger",
                  },
                ]}
              />
            )}
          </>
        )}
    </li>
  );
}

/** What an entry says, in place of its line, or on the last line for a new one. */
function EntryForm(
  props: {
    readonly entry?: PersonalizationEntry;
    /** What the fields together are about. */
    readonly label: string;
    readonly onCancel: () => void;
    readonly onSave: (values: Values) => Promise<string>;
    readonly section: PersonalizationSection;
    readonly submit: string;
  },
) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useDocumentEvent<KeyboardEvent>("keydown", ({ key, target }) => {
    const inside = form.current?.contains(target as Node);
    if (inside && key === "Escape") props.onCancel();
  });

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const values = valuesOf(props.section, event.currentTarget);
    setBusy(true);
    setProblem("");
    const refused = await props.onSave(values);
    flushSync(() => {
      setBusy(false);
      setProblem(refused);
    });
    // The last line stands at the window's edge, and the reason below it.
    if (refused) form.current?.scrollIntoView({ block: "nearest" });
  };

  return (
    <form
      aria-busy={busy || undefined}
      aria-label={props.label}
      className="list-form"
      method="post"
      onSubmit={(event) => void submit(event)}
      ref={form}
    >
      <Fields entry={props.entry} section={props.section} />
      <div className="form-actions">
        <Button type="submit">{props.submit}</Button>
        <Button onClick={props.onCancel} variant="ghost">Cancel</Button>
      </div>
      {props.section === "contact-method-types"
        ? (
          <p className="hint">
            The kind tells an import what belongs here.
          </p>
        )
        : null}
      {problem ? <p className="field-problem" role="alert">{problem}</p> : null}
    </form>
  );
}

/** Whoever opens a form types over what is there, or puts the caret in it. */
const takeOver = (field: HTMLInputElement | null) => {
  field?.focus();
  field?.select();
};

function Fields(
  props: {
    readonly entry: PersonalizationEntry | undefined;
    readonly section: PersonalizationSection;
  },
) {
  const { entry } = props;
  const text = {
    autoComplete: "off",
    maxLength: 200,
    pattern: ".*\\S.*",
    required: true,
  } as const;
  switch (props.section) {
    case "contact-method-types":
      return (
        <>
          <label>
            Name
            <input
              {...text}
              defaultValue={entry?.name}
              name="name"
              ref={takeOver}
            />
          </label>
          <label>
            Kind
            <select
              defaultValue={entry?.contactKind ?? "custom"}
              name="contactKind"
            >
              {KINDS.map(([kind, label]) => (
                <option key={kind} value={kind}>{label}</option>
              ))}
            </select>
          </label>
        </>
      );
    case "relationship-types":
      return (
        <>
          <label>
            One is the
            <input
              {...text}
              defaultValue={entry?.forwardLabel}
              name="forwardLabel"
              placeholder="parent"
              ref={takeOver}
            />
          </label>
          <label>
            The other is the
            <input
              {...text}
              defaultValue={entry?.reverseLabel}
              name="reverseLabel"
              placeholder="child"
            />
          </label>
        </>
      );
    case "reminder-rules":
      return (
        <label>
          Days before
          <input
            defaultValue={entry?.daysBefore}
            max={3650}
            min={0}
            name="daysBefore"
            ref={takeOver}
            required
            type="number"
          />
        </label>
      );
    default:
      return (
        <label>
          <span className="sr-only">Name</span>
          <input
            {...text}
            defaultValue={entry?.name}
            name="name"
            ref={takeOver}
          />
        </label>
      );
  }
}

/** Mounts the lists over the chips and lines `personalization.astro` drew. */
export function mountPersonalization(
  root: ParentNode = document,
): () => void {
  const container = root.querySelector<HTMLElement>("[data-personalization]");
  if (!container) return () => undefined;
  return mountIsland(container, PERSONALIZATION_ISLAND, <Personalization />);
}
