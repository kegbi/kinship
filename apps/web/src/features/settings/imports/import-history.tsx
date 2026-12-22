/**
 * Past imports: what kind of file, how many people it brought and when. One
 * that nobody finished goes on where it was left; any other opens its report.
 */

import { useCallback } from "react";
import {
  type ImportSummary,
  listImports,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { mountIsland, useApi, useMember } from "../../../islands/core/index.ts";
import { chevronDownIcon, chevronRightIcon } from "../../../lib/icons.ts";
import type { Member } from "../../../lib/member.ts";
import { Ago } from "../ago.tsx";
import {
  fileKind,
  importHref,
  isWaiting,
  pastImports,
  rowCount,
} from "./imports.ts";
import { reportSummary } from "./report.ts";

export const IMPORT_HISTORY_ISLAND = "settings-import-history";

export function ImportHistory() {
  const member = useMember();
  if (member === "failed") return <Failed>This page didn’t load.</Failed>;
  return member ? <PastImports member={member} /> : <Loading />;
}

function PastImports({ member }: { readonly member: Member }) {
  const { workspaceId } = member;
  const read = useApi(
    useCallback(() => listImports(workspaceId), [workspaceId]),
  );
  if (read.status === "loading" || read.status === "idle") return <Loading />;
  if (!read.data) {
    return (
      <Failed onRetry={read.reload}>Your past imports didn’t load.</Failed>
    );
  }
  const { aside, shown } = pastImports(read.data.imports);
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="past-imports" className="section">
      <h2 id="past-imports">Past imports</h2>
      <Runs member={member} runs={shown} />
      {aside.length === 0 ? null : (
        <details className="folded">
          <summary className="add-more">
            Files you never imported <Icon path={chevronDownIcon} />
          </summary>
          <Runs member={member} runs={aside} />
        </details>
      )}
    </section>
  );
}

function Runs(
  props: { readonly member: Member; readonly runs: readonly ImportSummary[] },
) {
  return (
    <ul className="rows">
      {props.runs.map((run) => (
        <li key={run.importId}>
          <a className="row-link" href={importHref(run)}>
            <span className="row-main">
              <b>{fileKind(run)}</b>
              <span className="row-note block">
                {run.status === "failed"
                  ? "Nothing came in"
                  : run.preview
                  ? rowCount(run.preview.rowCount)
                  : reportSummary(run.report)} ·{" "}
                <Ago instant={run.createdAt} member={props.member} />
              </span>
            </span>
            {isWaiting(run)
              ? <span className="tag">Not finished</span>
              : run.status === "failed"
              ? <span className="tag">Didn’t work</span>
              : null}
            <Icon path={chevronRightIcon} />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Mounts the list over the region `import/index.astro` drew. */
export function mountImportHistory(root: ParentNode = document): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-import-history-surface]",
  );
  if (!container) return () => undefined;
  return mountIsland(container, IMPORT_HISTORY_ISLAND, <ImportHistory />);
}
