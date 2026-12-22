/** One past import: what came in, what is worth a look, what was left out. */

import { useCallback } from "react";
import { getImportReport } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import { mountIsland, useApi, useMember } from "../../../islands/core/index.ts";
import type { Member } from "../../../lib/member.ts";
import { Ago } from "../ago.tsx";
import { peopleCount } from "../exports/exports.ts";
import { fileKind, importHref, isWaiting, reportImportId } from "./imports.ts";
import { ReportParts } from "./report-parts.tsx";
import { newPeople } from "./report.ts";

export const IMPORT_REPORT_ISLAND = "settings-import-report";

export function ImportReportPage(props: { readonly pathname?: string }) {
  const member = useMember();
  const importId = reportImportId(
    props.pathname ?? globalThis.location.pathname,
  );
  if (!importId) return <Gone />;
  if (member === "failed") return <Failed>This page didn’t load.</Failed>;
  return member ? <Report importId={importId} member={member} /> : <Loading />;
}

function Report(
  props: { readonly importId: string; readonly member: Member },
) {
  const { importId, member } = props;
  const { workspaceId } = member;
  const read = useApi(
    useCallback(() => getImportReport(importId, workspaceId), [
      importId,
      workspaceId,
    ]),
  );
  if (read.status === "loading" || read.status === "idle") return <Loading />;
  if (read.problem?.status === 404) return <Gone />;
  if (!read.data) {
    return <Failed onRetry={read.reload}>The report didn’t load.</Failed>;
  }
  const run = read.data;
  const fresh = newPeople(run.report);
  return (
    <>
      <p className="mb-5">
        <b>{fresh > 0 ? peopleCount(fresh) : "Nobody new"}</b> · {fileKind(run)}
        {" "}
        · <Ago instant={run.createdAt} member={member} />
      </p>
      {isWaiting(run)
        ? (
          <div className="section">
            <p className="mb-3">This file hasn’t come in yet.</p>
            <a className={buttonVariants()} href={importHref(run)}>Continue</a>
          </div>
        )
        : run.status === "failed"
        ? (
          <div className="section">
            <p className="mb-3">
              This import didn’t work, and nothing of it came in.
            </p>
            <a className={buttonVariants()} href="/app/settings/import/new">
              Import a file
            </a>
          </div>
        )
        : <ReportParts done report={run.report} />}
    </>
  );
}

function Gone() {
  return <Failed>There is no import here.</Failed>;
}

/** Mounts the report over the region `import-report-shell.astro` drew. */
export function mountImportReport(
  root: ParentNode = document,
  pathname?: string,
): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-import-report-surface]",
  );
  if (!container) return () => undefined;
  return mountIsland(
    container,
    IMPORT_REPORT_ISLAND,
    <ImportReportPage {...(pathname ? { pathname } : {})} />,
  );
}
