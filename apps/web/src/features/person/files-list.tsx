/** Photos and documents kept with a person. */

import {
  type PersonFile,
  personFileContentUrl,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Actions } from "@/components/ui/actions.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { addIcon, fileIcon, linkIcon, trashIcon } from "../../lib/icons.ts";
import { dayOf, shortDate } from "../../lib/when.ts";
import { usePerson } from "./person-context.ts";
import type { Things } from "./use-things.ts";

/** Why a file cannot be opened. */
const HELD: Readonly<Record<PersonFile["status"], string>> = {
  available: "",
  missing: "The file is missing from the storage",
  processing: "Being checked",
  quarantined: "Held back: it didn’t pass the safety check",
};

function sizeWords(bytes: number, locale: string): string {
  const unit = bytes < 1_000_000 ? "kilobyte" : "megabyte";
  const size = bytes / (unit === "kilobyte" ? 1_000 : 1_000_000);
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: size < 10 ? 1 : 0,
    style: "unit",
    unit,
    unitDisplay: "short",
  }).format(size);
}

export function FilesList(
  { files, onRetry }: {
    readonly files: Things["files"];
    readonly onRetry: () => void;
  },
) {
  const { archived, open } = usePerson();
  const known = files === "failed" ? [] : files ?? [];
  const photos = known.filter(({ kind, status }) =>
    kind === "photo" && status === "available"
  );
  const others = known.filter((file) => !photos.includes(file));
  return (
    <section aria-labelledby="person-files" className="section">
      <div className="section-head">
        <h2 id="person-files" tabIndex={-1}>Photos and documents</h2>
        {archived ? null : (
          <button
            aria-haspopup="dialog"
            className="add-more"
            onClick={() => open({ is: "file" })}
            type="button"
          >
            <Icon path={addIcon} />
            File
          </button>
        )}
      </div>
      {files === "failed"
        ? <Failed onRetry={onRetry}>The files didn’t load.</Failed>
        : files === undefined
        ? <Loading lines={2} />
        : null}
      {files !== undefined && files !== "failed" && known.length === 0
        ? <p className="quiet">Nothing kept here yet.</p>
        : null}
      {photos.length > 0
        ? (
          <ul className="photos">
            {photos.map((file) => (
              <li key={file.fileId}>
                <a href={personFileContentUrl(file.personId, file.fileId)}>
                  <img
                    alt={file.title}
                    loading="lazy"
                    src={personFileContentUrl(file.personId, file.fileId)}
                  />
                </a>
                <FileMenu file={file} />
              </li>
            ))}
          </ul>
        )
        : null}
      {others.length > 0
        ? (
          <ul className="rows">
            {others.map((file) => <FileRow file={file} key={file.fileId} />)}
          </ul>
        )
        : null}
    </section>
  );
}

function FileRow({ file }: { readonly file: PersonFile }) {
  const { member, today } = usePerson();
  const day = dayOf(file.createdAt, member.effectiveTimezone);
  return (
    <li>
      <Icon className="faint" path={fileIcon} />
      <span className="row-main">
        {file.status === "available"
          ? (
            <a
              className="row-title"
              href={personFileContentUrl(file.personId, file.fileId)}
            >
              {file.title}
            </a>
          )
          : <span className="row-title">{file.title}</span>}
        <span className="row-note block">
          {HELD[file.status] ||
            `${sizeWords(file.byteSize, member.locale)}, added ${
              shortDate(day, today, member.locale)
            }`}
        </span>
      </span>
      <FileMenu file={file} />
    </li>
  );
}

function FileMenu({ file }: { readonly file: PersonFile }) {
  const { archived, open } = usePerson();
  const opens = file.status === "available";
  // Nothing can be done with what is held back while they are archived.
  if (!opens && archived) return null;
  return (
    <Actions
      label={`More for ${file.title}`}
      of={[
        opens && {
          href: personFileContentUrl(file.personId, file.fileId),
          icon: linkIcon,
          name: "Open",
        },
        !archived && {
          icon: trashIcon,
          name: "Delete",
          onSelect: () => open({ file, is: "remove-file" }),
          tone: "danger",
        },
      ]}
    />
  );
}
