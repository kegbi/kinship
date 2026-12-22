/** The words the storage page says about files. */

import type {
  StorageFileLookupItem,
  StorageSettings,
} from "../../../../../../packages/contracts/generated/auth-client.ts";

/** A size in the largest unit that keeps it at or above one. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${
    new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
  } ${units[unit]}`;
}

export function fileCount(count: number): string {
  return count === 1 ? "1 file" : `${count} files`;
}

export interface StorageProblem {
  readonly note: string;
  readonly title: string;
}

/** What is wrong with some of the files; nothing when all is well. */
export function storageProblems(
  settings: StorageSettings,
): readonly StorageProblem[] {
  const { missing, processing, quarantined } = settings.usage;
  const is = (count: number) => count === 1 ? "is" : "are";
  return [
    settings.provider.health === "unavailable" && {
      note:
        "Nothing is lost. They will open again once Kinship can reach them.",
      title: "Files can’t be opened right now",
    },
    missing > 0 && {
      note:
        "Kinship knows about them but no longer has their content. Add them again where they belong.",
      title: `${fileCount(missing)} ${is(missing)} missing`,
    },
    quarantined > 0 && {
      note:
        "What is inside doesn’t match the kind of file it says it is, so it can’t be opened.",
      title: `${fileCount(quarantined)} ${is(quarantined)} held back`,
    },
    processing > 0 && {
      note: "This takes a moment. They can be opened once it is done.",
      title: `${fileCount(processing)} ${is(processing)} still being checked`,
    },
  ].filter((problem) => problem !== false);
}

/** What a found file cannot do, in a word; nothing when it opens. */
export const FILE_STATE: Readonly<
  Record<StorageFileLookupItem["status"], string>
> = {
  available: "",
  missing: "Missing",
  processing: "Being checked",
  quarantined: "Held back",
};
