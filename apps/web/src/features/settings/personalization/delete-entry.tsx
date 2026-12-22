/** Asks before an entry goes, and what takes its place where it is used. */

import { type SubmitEvent, useRef, useState } from "react";
import type {
  PersonalizationEntry,
  PersonalizationSection,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { nameOf, usage } from "./personalization.ts";

export function DeleteEntry(
  props: {
    readonly entries: readonly PersonalizationEntry[];
    /** Nothing while nothing is asked. */
    readonly entry: PersonalizationEntry | undefined;
    readonly onCancel: () => void;
    /** Deletes it, and answers why it did not. */
    readonly onDelete: (
      entry: PersonalizationEntry,
      instead?: string,
    ) => Promise<string>;
    readonly section: PersonalizationSection;
  },
) {
  const { entry, section } = props;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // The words stay while the dialog closes.
  const [last, setLast] = useState(entry);
  if (entry && entry !== last) {
    setLast(entry);
    if (entry.id !== last?.id) setProblem("");
  }
  const form = useRef<HTMLFormElement>(null);
  if (!last) return null;
  const others = props.entries.filter(({ id }) => id !== last.id);
  const people = section === "tags" || section === "gender-options";
  const used = usage(section, last.referenceCount);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const instead = new FormData(event.currentTarget).get("instead");
    setBusy(true);
    setProblem("");
    setProblem(
      await props.onDelete(last, instead ? String(instead) : undefined),
    );
    setBusy(false);
  };

  return (
    <ConfirmDialog
      busy={busy}
      confirmLabel="Delete"
      onCancel={() => {
        setProblem("");
        props.onCancel();
      }}
      onConfirm={() => form.current?.requestSubmit()}
      open={entry !== undefined}
      problem={problem || undefined}
      title={`Delete “${nameOf(last)}”?`}
    >
      {last.referenceCount > 0
        ? people
          ? `${used} ${last.referenceCount === 1 ? "has" : "have"} it.`
          : `It is ${used?.toLowerCase()}.`
        : used
        ? "It isn’t used anywhere."
        : null}
      <form
        className="form mt-4 text-foreground"
        method="post"
        onSubmit={(event) => void submit(event)}
        ref={form}
      >
        {last.referenceCount > 0 && others.length > 0
          ? (
            <label>
              {people ? "What they get instead" : "What takes its place"}
              <select defaultValue="" name="instead" required>
                <option disabled value="">Choose one</option>
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    {nameOf(other)}
                  </option>
                ))}
              </select>
            </label>
          )
          : null}
      </form>
    </ConfirmDialog>
  );
}
