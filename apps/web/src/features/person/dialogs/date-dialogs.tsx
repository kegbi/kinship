/** A date that comes round every year, known at least in part. */

import { useState } from "react";
import {
  createImportantDate,
  deleteImportantDate,
  type ImportantDate,
  updateImportantDate,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { ChoiceChip } from "../../add/form-row.tsx";
import { dateName } from "../dates.ts";
import { usePerson, useWrite } from "../person-context.ts";
import { DateParts, readDate } from "./date-parts.tsx";
import { Check, Extra, filled } from "./fields.tsx";

type Kind = ImportantDate["kind"];

const KINDS: readonly (readonly [Kind, string])[] = [
  ["birthday", "Birthday"],
  ["first_met", "The day you met"],
  ["custom", "Another date"],
  ["deceased", "The day they died"],
];

export function DateDialog(
  { date: opened, kind: preset }: {
    readonly date?: ImportantDate | undefined;
    readonly kind?: Kind | undefined;
  },
) {
  const { close, firstName, member, person, personId, rail } = usePerson();
  const { workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  const dates = rail["important-dates"].status === "ready"
    ? rail["important-dates"].value.dates
    : [];
  // As it stands now: it may have been read again since the dialog opened.
  const date = opened && (dates.find(({ id }) => id === opened.id) ?? opened);
  // There is one birthday, one first day, and one last one.
  const kinds = KINDS.filter(([kind]) =>
    kind === date?.kind || kind === "custom" ||
    !dates.some((one) => one.kind === kind) &&
      (kind !== "deceased" || person.isDeceased)
  );
  const [kind, setKind] = useState<Kind>(
    date?.kind ?? preset ?? kinds[0]?.[0] ?? "custom",
  );
  const [hasYear, setHasYear] = useState(date?.year !== undefined);

  const save = async (fields: FormData) => {
    const read = readDate(fields);
    if ("problem" in read) return refuse(read.problem);
    const { label, notes } = filled(fields, ["label", "notes"]);
    if (kind === "custom" && !label) return refuse("Write what day it is.");
    if (read.precision === "unknown" && !notes) {
      return refuse("Write as much of the date as you know.");
    }
    const input = {
      ...read,
      isAgeBased: date?.isAgeBased ?? false,
      isYearApproximate: read.year !== undefined && fields.has("about"),
      kind,
      ...(kind === "custom" ? { label } : {}),
      ...(notes ? { notes } : {}),
    } as Parameters<typeof createImportantDate>[1];
    const saved = await write<unknown>(() =>
      date
        ? updateImportantDate(
          personId,
          date.id,
          { ...input, expectedUpdatedAt: date.updatedAt },
          workspaceId,
        )
        : createImportantDate(personId, input, workspaceId), {
      unkeyed: !date,
    });
    if (saved) close("dates");
  };

  return (
    <FormDialog
      busy={busy}
      dirty={date !== undefined && kind !== date.kind}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      remove={date && {
        detail: "What is written about it goes too, and its reminders stop.",
        label: "Delete date",
        onRemove: () =>
          void write(() =>
            deleteImportantDate(personId, date.id, {
              expectedUpdatedAt: date.updatedAt,
            }, workspaceId)
          ).then((gone) => gone && close("dates")),
        question: date.kind === "birthday"
          ? `Delete ${firstName}’s birthday?`
          : `Delete “${dateName(date)}”?`,
      }}
      title={date
        ? "Edit date"
        : KINDS.find(([kind]) => kind === preset)?.[1] ?? "Add a date"}
    >
      {kinds.length > 1 && !preset
        ? (
          <div className="choices" role="group" aria-label="What day it is">
            {kinds.map(([value, words]) => (
              <ChoiceChip
                key={value}
                on={kind === value}
                onChoose={() => setKind(value)}
              >
                {words}
              </ChoiceChip>
            ))}
          </div>
        )
        : null}
      {kind === "custom"
        ? (
          <label>
            What day is it?
            <input
              defaultValue={date?.label}
              maxLength={200}
              name="label"
              placeholder="Wedding anniversary"
            />
          </label>
        )
        : null}
      <div>
        <DateParts date={date} locale={member.locale} onYear={setHasYear} />
        <p className="hint mt-1.5">Leave out what you don’t know.</p>
      </div>
      {hasYear
        ? (
          <Check defaultChecked={date?.isYearApproximate ?? false} name="about">
            The year is a guess
          </Check>
        )
        : null}
      <Extra label="Note" shown={Boolean(date?.notes)}>
        <label>
          Note
          <textarea
            defaultValue={date?.notes}
            maxLength={2000}
            name="notes"
            rows={2}
          />
        </label>
      </Extra>
    </FormDialog>
  );
}
