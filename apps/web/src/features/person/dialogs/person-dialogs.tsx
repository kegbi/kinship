/**
 * Every dialog of a person's page. They come with the first one that opens,
 * so reading a page does not wait for what changes it.
 */

import type { PersonDialog } from "../person-context.ts";
import { DateDialog } from "./date-dialogs.tsx";
import { EntryDialog, RemoveEntry } from "./entry-dialogs.tsx";
import { FactDialog } from "./fact-dialogs.tsx";
import {
  DeleteDialog,
  EditDialog,
  MergePersonDialog,
  PictureDialog,
} from "./identity-dialogs.tsx";
import { FileDialog, RemoveFile } from "./file-dialogs.tsx";
import { LifeEventDialog } from "./life-event-dialog.tsx";
import {
  ArchiveGift,
  CancelDebt,
  DebtDialog,
  GiftDialog,
  RuleDialog,
  SettleDialog,
} from "./money-dialogs.tsx";
import {
  PersonTaskDialog,
  ReminderDialog,
  RhythmDialog,
} from "./planning-dialogs.tsx";
import { RelationshipDialog } from "./relationship-dialog.tsx";

export function PersonDialogs({ dialog }: { readonly dialog: PersonDialog }) {
  switch (dialog.is) {
    case "archive-gift":
      return <ArchiveGift gift={dialog.gift} />;
    case "cancel-debt":
      return <CancelDebt debt={dialog.debt} />;
    case "date":
      return <DateDialog date={dialog.date} kind={dialog.kind} />;
    case "debt":
      return <DebtDialog debt={dialog.debt} />;
    case "delete":
      return <DeleteDialog />;
    case "edit":
      return <EditDialog />;
    case "entry":
      return <EntryDialog item={dialog.item} />;
    case "fact":
      return <FactDialog id={dialog.id} section={dialog.section} />;
    case "file":
      return <FileDialog />;
    case "gift":
      return <GiftDialog gift={dialog.gift} />;
    case "life-event":
      return <LifeEventDialog />;
    case "merge":
      return <MergePersonDialog />;
    case "picture":
      return <PictureDialog />;
    case "relationship":
      return <RelationshipDialog id={dialog.id} />;
    case "reminder":
      return <ReminderDialog id={dialog.id} />;
    case "remove-entry":
      return <RemoveEntry item={dialog.item} />;
    case "remove-file":
      return <RemoveFile file={dialog.file} />;
    case "rhythm":
      return <RhythmDialog />;
    case "rule":
      return dialog.rule ? <RuleDialog rule={dialog.rule} /> : null;
    case "settle":
      return <SettleDialog debt={dialog.debt} />;
    case "task":
      return <PersonTaskDialog task={dialog.task} />;
  }
}
