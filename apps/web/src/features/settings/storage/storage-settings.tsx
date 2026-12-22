/**
 * Storage: how many files there are and how much room they take, what is
 * wrong with some of them when something is, and a field that finds one by its
 * name or by the person it belongs to.
 */

import { useCallback, useEffect, useId, useState } from "react";
import {
  getStorageSettings,
  type StorageFileLookupItem,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  mountIsland,
  useApi,
  useLatestRequest,
  useMember,
} from "../../../islands/core/index.ts";
import { searchIcon } from "../../../lib/icons.ts";
import type { Member } from "../../../lib/member.ts";
import { Ago } from "../ago.tsx";
import {
  FILE_STATE,
  fileCount,
  formatBytes,
  storageProblems,
} from "./storage-settings.ts";

export const STORAGE_SETTINGS_ISLAND = "settings-storage";
const TYPING_MS = 200;
/** The most files one search answers with. */
const FOUND_AT_MOST = 20;

export function StorageSettingsPage() {
  const member = useMember();
  if (member === "failed") return <Failed>This page didn’t load.</Failed>;
  return member ? <Storage member={member} /> : <Loading />;
}

function Storage({ member }: { readonly member: Member }) {
  const { locale, workspaceId } = member;
  const read = useApi(
    useCallback(() => getStorageSettings(undefined, workspaceId), [
      workspaceId,
    ]),
  );
  if (read.status === "loading" || read.status === "idle") return <Loading />;
  if (!read.data) {
    return (
      <Failed onRetry={read.reload}>
        How much is stored didn’t load.
      </Failed>
    );
  }
  const { maximumUploadBytes, usage } = read.data;
  const problems = storageProblems(read.data);
  return (
    <>
      <section className="section" id="usage-and-limits">
        {usage.totalFiles === 0
          ? (
            <p>
              No photos or files yet. You add them on someone’s page, up to{" "}
              {formatBytes(maximumUploadBytes, locale)} each.
            </p>
          )
          : (
            <p>
              <b>
                {fileCount(usage.totalFiles)},{" "}
                {formatBytes(usage.totalBytes, locale)} in all
              </b>
              . Each can be up to {formatBytes(maximumUploadBytes, locale)}.
            </p>
          )}
      </section>
      {problems.length === 0
        ? null
        : (
          <ul className="rows section" id="object-state">
            {problems.map((problem) => (
              <li key={problem.title}>
                <div className="row-main">
                  <p className="row-title">{problem.title}</p>
                  <p className="row-note">{problem.note}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      {usage.totalFiles === 0 ? null : <FindFile member={member} />}
    </>
  );
}

function FindFile({ member }: { readonly member: Member }) {
  const { workspaceId } = member;
  const id = useId();
  const request = useLatestRequest();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<
    readonly StorageFileLookupItem[] | "failed" | undefined
  >(undefined);
  const wanted = query.trim();

  const search = useCallback(async (text: string) => {
    const answer = await request(() => getStorageSettings(text, workspaceId));
    if (answer) setFound(answer.data?.files ?? "failed");
  }, [request, workspaceId]);
  useEffect(() => {
    if (!wanted) return;
    const timer = setTimeout(() => void search(wanted), TYPING_MS);
    return () => clearTimeout(timer);
  }, [search, wanted]);

  return (
    <section aria-labelledby={id} className="section" id="file-lookup">
      <h2 id={id}>Find a file</h2>
      <div className="search-field">
        <Icon path={searchIcon} />
        <input
          aria-labelledby={id}
          autoComplete="off"
          maxLength={100}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Its name, or whose it is"
          type="search"
          value={query}
        />
      </div>
      <div aria-live="polite" className="mt-3">
        {!wanted || !found
          ? null
          : found === "failed"
          ? (
            <Failed onRetry={() => void search(wanted)}>
              The search didn’t work.
            </Failed>
          )
          : found.length === 0
          ? <p className="quiet">No file by that name.</p>
          : <FoundFiles files={found} member={member} />}
      </div>
    </section>
  );
}

function FoundFiles(
  props: {
    readonly files: readonly StorageFileLookupItem[];
    readonly member: Member;
  },
) {
  const { files, member } = props;
  return (
    <>
      <ul className="rows">
        {files.map((file) => (
          <li key={file.fileId}>
            <div className="row-main">
              <p className="row-title">{file.title}</p>
              <p className="row-note">
                {file.filename === file.title ? null : `${file.filename} · `}
                {formatBytes(file.byteSize, member.locale)} ·{" "}
                <Ago instant={file.createdAt} member={member} />
              </p>
            </div>
            <div className="row-end">
              {FILE_STATE[file.status]
                ? <span className="tag">{FILE_STATE[file.status]}</span>
                : null}
              {file.personId && file.personName
                ? <a href={`/app/people/${file.personId}`}>{file.personName}</a>
                : null}
            </div>
          </li>
        ))}
      </ul>
      {files.length < FOUND_AT_MOST ? null : (
        <p className="hint">
          These are the newest 20. Type more to narrow them down.
        </p>
      )}
    </>
  );
}

/** Mounts the page over the region `storage.astro` drew. */
export function mountStorageSettings(
  root: ParentNode = document,
): () => void {
  const container = root.querySelector<HTMLElement>("[data-storage-surface]");
  if (!container) return () => undefined;
  return mountIsland(
    container,
    STORAGE_SETTINGS_ISLAND,
    <StorageSettingsPage />,
  );
}
