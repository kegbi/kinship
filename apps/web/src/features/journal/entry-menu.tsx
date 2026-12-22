/** What can be done with an entry: change it, or delete it once asked. */

import { useState } from "react";
import { deleteJournalItem } from "../../../../../packages/contracts/generated/auth-client.ts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu.tsx";
import { settle } from "../../islands/core/index.ts";
import { noteIcon, trashIcon } from "../../lib/icons.ts";
import type { MenuPart } from "../../components/ui/on-demand-menu.tsx";
import type { JournalView } from "./use-journal.ts";

/** What deleting an entry takes away, and what is asked before it does. */
export interface Removal {
  readonly detail: string;
  readonly itemIds: readonly string[];
  readonly label: string;
  readonly question: string;
}

export interface EntryMenuProps extends MenuPart {
  readonly journal: JournalView;
  readonly label: string;
  /** What is only linked has nothing to change. */
  readonly onEdit?: (() => void) | undefined;
  readonly removal: Removal;
}

export function EntryMenu(props: EntryMenuProps) {
  const { journal, onEdit, removal } = props;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const remove = async () => {
    setBusy(true);
    setProblem("");
    for (const id of removal.itemIds) {
      const answer = await settle(() =>
        deleteJournalItem(id, journal.member.workspaceId)
      );
      if (!answer.data && answer.problem?.status !== 404) {
        setBusy(false);
        setProblem(answer.problem?.detail ?? "It’s still here. Try again.");
        return;
      }
      journal.apply({ gone: [id] });
    }
    // What had the focus is gone with it.
    document.getElementById("main-content")?.focus();
  };
  return (
    <>
      <Menu label={props.label} trigger={props.trigger}>
        {onEdit
          ? (
            <>
              <MenuItem icon={noteIcon} onSelect={onEdit}>Edit</MenuItem>
              <MenuLine />
            </>
          )
          : null}
        <MenuItem
          icon={trashIcon}
          onSelect={() => {
            setProblem("");
            setAsking(true);
          }}
          tone="danger"
        >
          {removal.label}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        busy={busy}
        confirmLabel={removal.label}
        onCancel={() => setAsking(false)}
        onConfirm={() => void remove()}
        open={asking}
        problem={problem}
        title={removal.question}
      >
        {removal.detail}
      </ConfirmDialog>
    </>
  );
}
