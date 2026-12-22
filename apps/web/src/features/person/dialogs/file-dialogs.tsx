/** Keeping a photo or a document with a person, and deleting it again. */

import { useRef } from "react";
import {
  type PersonFile,
  removePersonFile,
  uploadPersonFile,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { usePerson, useWrite } from "../person-context.ts";
import { textOf } from "./fields.tsx";

export const PICTURES = "image/jpeg,image/png,image/webp";
const DOCUMENTS =
  "application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** The most one file may have. */
export const FILE_LIMIT = 10 * 1024 * 1024;
export const TOO_LARGE =
  "That file is larger than 10 MB. Choose a smaller one.";

/** Leaves "Report.pdf" as "Report". */
const titleOf = (file: File) =>
  file.name.replace(/\.[^.]+$/u, "").slice(0, 200) || file.name.slice(0, 200);

export function FileDialog() {
  const { close, member: { workspaceId }, personId } = usePerson();
  const { busy, problem, refuse, write } = useWrite();
  const chosen = useRef<File>(undefined);
  const title = useRef<HTMLInputElement>(null);
  const suggested = useRef("");
  return (
    <FormDialog
      busy={busy}
      onClose={() => close()}
      onSave={(fields) => {
        const file = chosen.current;
        if (!file) return refuse("Choose a photo or a document first.");
        if (file.size > FILE_LIMIT) return refuse(TOO_LARGE);
        void write(
          () =>
            uploadPersonFile(personId, {
              file,
              kind: file.type.startsWith("image/") ? "photo" : "document",
              title: textOf(fields, "title") || titleOf(file),
            }, workspaceId),
          { also: "things", unkeyed: true },
        ).then((saved) => saved && close("files"));
      }}
      problem={problem}
      title="Add a photo or document"
    >
      <label>
        File
        <input
          accept={`${PICTURES},${DOCUMENTS}`}
          onChange={(event) => {
            const file = chosen.current = event.target.files?.[0];
            const field = title.current;
            // A title somebody wrote themselves stays.
            if (!file || field?.value !== suggested.current) return;
            field.value = suggested.current = titleOf(file);
          }}
          type="file"
        />
        <span className="hint">
          A picture, PDF, Word, or text file, up to 10 MB.
        </span>
      </label>
      <label>
        Title
        <input maxLength={200} name="title" ref={title} />
      </label>
    </FormDialog>
  );
}

export function RemoveFile({ file }: { readonly file: PersonFile }) {
  const { close, member: { workspaceId } } = usePerson();
  const { busy, problem, write } = useWrite();
  return (
    <ConfirmDialog
      busy={busy}
      confirmLabel="Delete file"
      onCancel={() => close()}
      onConfirm={() =>
        void write(
          () => removePersonFile(file.personId, file.fileId, workspaceId),
          { also: "things" },
        ).then((gone) => gone && close("files"))}
      open
      problem={problem}
      title={`Delete “${file.title}”?`}
    >
      This can’t be undone.
    </ConfirmDialog>
  );
}
