/** Something big that happened in their life, dated as far as it is known. */

import { useCallback } from "react";
import {
  createPersonLifeEvent,
  deletePersonLifeEvent,
  listPersonLifeEvents,
  type PersonLifeEvent,
  type PersonLifeEventType,
  type PersonTimelineItem,
  updatePersonLifeEvent,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { toast, useApi } from "../../../islands/core/index.ts";
import { FormRow } from "../../add/form-row.tsx";
import { usePerson, useWrite } from "../person-context.ts";
import { DateParts, readDate } from "./date-parts.tsx";
import { Extra, filled, textOf } from "./fields.tsx";
import { useClosing } from "./use-closing.ts";
import { useRevision } from "./use-revision.ts";

/** What is lost with an event. */
export const EVENT_GONE = "Any reminder of it goes too. This can’t be undone.";

/** Opens once the event and the kinds there are have been read. */
export function LifeEventDialog(
  { item }: { readonly item?: PersonTimelineItem | undefined },
) {
  const { close, member: { workspaceId }, personId } = usePerson();
  const { data, status } = useApi(
    useCallback(
      () => listPersonLifeEvents(personId, workspaceId),
      [personId, workspaceId],
    ),
  );
  const event = item && data?.events.find(({ id }) => id === item.id);
  const failed = status === "problem" || status === "unavailable" ||
    data !== undefined && item !== undefined && !event;
  useClosing(failed, () => {
    toast("That didn’t open. Try again.", "error");
    close();
  });
  return data && !failed
    ? <LifeEventForm event={event} item={item} types={data.types} />
    : null;
}

function LifeEventForm(
  { event, item, types }: {
    readonly event: PersonLifeEvent | undefined;
    readonly item: PersonTimelineItem | undefined;
    readonly types: readonly PersonLifeEventType[];
  },
) {
  const { close, member, personId } = usePerson();
  const { workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  // The later of the two: the history is read again after a refusal.
  const known = useRevision(item);
  const expectedUpdatedAt = event && event.updatedAt > known
    ? event.updatedAt
    : known;

  const save = async (fields: FormData) => {
    const date = readDate(fields);
    if ("problem" in date) return refuse(date.problem);
    const words = filled(fields, ["name", "note"]);
    const typeId = textOf(fields, "typeId");
    if (!words.name && !typeId) return refuse("Write what happened.");
    const { day, month, precision, year } = date;
    const input = {
      ...words,
      ...(day === undefined ? {} : { day }),
      ...(month === undefined ? {} : { month }),
      precision,
      ...(typeId ? { typeId } : {}),
      ...(year === undefined ? {} : { year }),
    };
    const saved = await write<unknown>(
      () =>
        event
          ? updatePersonLifeEvent(
            personId,
            event.id,
            { ...input, expectedUpdatedAt },
            workspaceId,
          )
          : createPersonLifeEvent(personId, input, workspaceId),
      { also: "history", unkeyed: !event },
    );
    if (saved) close("history");
  };

  const offered = event?.typeId &&
      !types.some(({ id }) => id === event.typeId)
    ? [{ id: event.typeId, name: event.typeName ?? "" }, ...types]
    : types;
  return (
    <FormDialog
      busy={busy}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      remove={event && {
        detail: EVENT_GONE,
        label: "Delete event",
        onRemove: () =>
          void write(
            () =>
              deletePersonLifeEvent(
                personId,
                event.id,
                { expectedUpdatedAt },
                workspaceId,
              ),
            { also: "history" },
          ).then((gone) => gone && close("history")),
        question: `Delete “${event.name ?? event.typeName}”?`,
      }}
      title="Something big in their life"
    >
      <label>
        What happened?
        <input
          defaultValue={event?.name}
          maxLength={200}
          name="name"
          placeholder="Moved to Lisbon"
        />
      </label>
      {offered.length > 0
        ? (
          <FormRow label="Kind">
            <select
              aria-label="Kind"
              className="chip"
              defaultValue={event?.typeId ?? ""}
              name="typeId"
            >
              <option value="">Not said</option>
              {offered.map(({ id, name }) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </FormRow>
        )
        : null}
      <div>
        <DateParts date={event?.date} locale={member.locale} />
        <p className="hint mt-1.5">Leave out what you don’t know.</p>
      </div>
      <Extra label="More about it" shown={Boolean(event?.note)}>
        <label>
          More about it
          <textarea
            defaultValue={event?.note}
            maxLength={10_000}
            name="note"
            rows={4}
          />
        </label>
      </Extra>
    </FormDialog>
  );
}
