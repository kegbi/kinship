/**
 * What else can be done while writing: write about another day, or link
 * something that was logged as a contact.
 */

import { type RefObject, useState } from "react";
import {
  getJournalItem,
  type JournalTimelineItem,
  linkJournalActivity,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { Menu, MenuItem } from "@/components/ui/menu.tsx";
import { settle, toast, UNSURE } from "../../islands/core/index.ts";
import { calendarIcon, linkIcon } from "../../lib/icons.ts";
import {
  addDays,
  dayOf,
  longDay,
  shortDate,
  wallClock,
} from "../../lib/when.ts";
import type { MenuPart } from "../../components/ui/on-demand-menu.tsx";
import type { Journal } from "./use-journal.ts";

export interface WritingMenuProps extends MenuPart {
  readonly journal: Journal;
  readonly label: string;
  readonly onWhen: (when: string | undefined) => void;
  /** What a clock on the wall showed, once it is not about now. */
  readonly when: string | undefined;
  /** Where that can be changed, while it is shown. */
  readonly whenField: RefObject<HTMLInputElement | null>;
}

export function WritingMenu(props: WritingMenuProps) {
  const { journal, onWhen, when, whenField } = props;
  const [linking, setLinking] = useState(false);
  const yesterday = () => {
    const now = wallClock(new Date(), journal.member.effectiveTimezone);
    onWhen(`${addDays(journal.today, -1)}${now.slice(10)}`);
  };
  return (
    <>
      <Menu
        disabled={props.disabled === true}
        finalFocus={() => whenField.current ?? true}
        label={props.label}
        trigger={props.trigger}
      >
        {when === undefined
          ? (
            <MenuItem icon={calendarIcon} onSelect={yesterday}>
              Another day
            </MenuItem>
          )
          : (
            <MenuItem icon={calendarIcon} onSelect={() => onWhen(undefined)}>
              Today after all
            </MenuItem>
          )}
        {journal.linkable.length > 0
          ? (
            <MenuItem icon={linkIcon} onSelect={() => setLinking(true)}>
              Link something you did
            </MenuItem>
          )
          : null}
      </Menu>
      {linking
        ? <LinkDialog journal={journal} onClose={() => setLinking(false)} />
        : null}
    </>
  );
}

/** Puts something that was logged as a contact into the journal, on its day. */
function LinkDialog(
  { journal, onClose }: {
    readonly journal: Journal;
    readonly onClose: () => void;
  },
) {
  const { locale, effectiveTimezone, workspaceId } = journal.member;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const link = async (fields: FormData) => {
    const activity = journal.linkable.find(({ id }) =>
      id === fields.get("activity")
    );
    if (!activity) return setProblem("Choose what it was.");
    setBusy(true);
    setProblem("");
    const linked = await settle(() =>
      linkJournalActivity(activity.id, workspaceId)
    );
    if (!linked.data) {
      setBusy(false);
      return setProblem(linked.problem?.detail ?? UNSURE);
    }
    // Who was there comes with the item; without it the line has no names.
    const { id, occurredAt } = linked.data;
    const read = await settle(() => getJournalItem(id, workspaceId));
    const item: JournalTimelineItem = read.data?.item ?? {
      activity: {
        id: activity.id,
        participants: [],
        summary: activity.summary,
      },
      id,
      occurredAt,
      type: "activity",
    };
    journal.apply({ items: [item] });
    const day = dayOf(occurredAt, effectiveTimezone);
    toast(`Linked under ${longDay(day, locale)}.`);
    onClose();
  };
  return (
    <FormDialog
      busy={busy}
      onClose={onClose}
      onSave={(fields) => void link(fields)}
      problem={problem}
      saveLabel="Link"
      title="Link something you did"
    >
      <label>
        What was it?
        <select defaultValue="" name="activity">
          <option disabled value="">Choose…</option>
          {journal.linkable.map(({ happenedAt, id, summary }) => (
            <option key={id} value={id}>
              {summary} · {shortDate(
                dayOf(happenedAt, effectiveTimezone),
                journal.today,
                locale,
              )}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        It shows on its own day, with who was there.
      </p>
    </FormDialog>
  );
}
