/**
 * Deleting several people: who they are, that it is for good, and a word to
 * write first. What each of them is at is read as this opens, and only what
 * was read then is deleted: somebody changed meanwhile stays. It is about whom
 * it named when it opened, whatever happens to the choice behind it.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { PeopleDirectoryLifecycle } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import {
  deleteSelection,
  type Deletion,
  type DeletionPreview,
  previewDeletionSelection,
} from "./delete-selection.ts";
import { countWords, type Selection } from "./people-list.ts";

const WORD = "delete";

export function DeletePeople(
  { lifecycle, onClose, onDeleted, selection, workspaceId }: {
    readonly lifecycle: PeopleDirectoryLifecycle;
    readonly onClose: () => void;
    readonly onDeleted: (deletion: Deletion) => void;
    readonly selection: Selection;
    readonly workspaceId: string;
  },
) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [names] = useState(() => [...selection]);
  const previews = useRef<Promise<readonly DeletionPreview[]>>(
    Promise.resolve([]),
  );
  const look = useEffectEvent((signal: AbortSignal) => {
    previews.current = previewDeletionSelection(
      names.map(([id]) => id),
      workspaceId,
      signal,
    );
  });
  useEffect(() => {
    const closed = new AbortController();
    look(closed.signal);
    return () => closed.abort();
  }, []);

  const whom = names.length === 1 ? names[0]![1] : countWords(names.length);
  const remove = async (fields: FormData) => {
    if (String(fields.get("word")).trim().toLowerCase() !== WORD) {
      return setProblem(`Write “${WORD}” to go ahead.`);
    }
    setProblem(undefined);
    setBusy(true);
    onDeleted(await deleteSelection(await previews.current, workspaceId));
  };
  return (
    <FormDialog
      busy={busy}
      destructive
      onClose={onClose}
      onSave={(fields) => void remove(fields)}
      problem={problem}
      saveLabel={`Delete ${countWords(names.length)}`}
      title={`Delete ${whom}?`}
    >
      <p>
        They disappear from Kinship for everyone in this workspace, and can’t be
        brought back. What was written down about them is kept in the database,
        out of sight.
        {lifecycle === "active"
          ? " If you only want them out of the way, archive them instead."
          : null}
      </p>
      {names.length > 1
        ? (
          <ul aria-label="Who is deleted" className="people-going">
            {names.map(([id, name]) => <li key={id}>{name}</li>)}
          </ul>
        )
        : null}
      <label>
        <span>
          Write <b>{WORD}</b> to go ahead
        </span>
        <input autoComplete="off" name="word" />
      </label>
    </FormDialog>
  );
}
