/**
 * Export: which file to make, one button that makes it and starts its
 * download, and the files made before, each kept for a week.
 *
 * A download link works once and for minutes, so it is asked for at the press
 * and never drawn.
 */

import {
  type SubmitEvent,
  useCallback,
  useEffect,
  useId,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  createExportDownload,
  createWorkspaceExport,
  type ExportFormat,
  type ExportSummary,
  listExports,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  mountIsland,
  settle,
  useApi,
  useMember,
} from "../../../islands/core/index.ts";
import type { Member } from "../../../lib/member.ts";
import { clearSessionCache } from "../../../lib/workspace-context.ts";
import { Ago } from "../ago.tsx";
import { resolveSettingsContext } from "../shared/context.ts";
import {
  enteredPassword,
  isReauthenticationRequired,
} from "../shared/reauthentication.ts";
import { StepUpPassword } from "../shared/step-up-password.tsx";
import {
  EXPORT_FORMATS,
  exportProblem,
  formatLabel,
  goneBecause,
  peopleCount,
} from "./exports.ts";

export const EXPORTS_ISLAND = "settings-exports";

/** Saves the file behind `href`, as pressing a link to it would. */
function startDownload(href: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = "";
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

export function ExportsPage() {
  const member = useMember();
  if (member === "failed") return <Failed>This page didn’t load.</Failed>;
  return member ? <Exports member={member} /> : <Loading />;
}

function Exports({ member }: { readonly member: Member }) {
  const { workspaceId } = member;
  const id = useId();
  const past = useApi(
    useCallback(() => listExports(workspaceId), [workspaceId]),
  );
  const [made, setMade] = useState<readonly ExportSummary[]>([]);
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [asksPassword, setAsksPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [problem, setProblem] = useState("");
  const [lost, setLost] = useState("");

  useEffect(() => {
    void resolveSettingsContext({ stepUp: true }).then((context) =>
      setAsksPassword(context?.passwordRequired === true)
    );
  }, []);

  const download = async (run: ExportSummary) => {
    setLost("");
    const link = await settle(() =>
      createExportDownload(run.exportId, workspaceId)
    );
    if (link.data) startDownload(link.data.href);
    else setLost("The file didn’t download. Try again.");
  };

  const create = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const entered = enteredPassword(form);
    setBusy(true);
    setDone("");
    setProblem("");
    const answer = await settle(() =>
      createWorkspaceExport(
        workspaceId,
        format,
        "password" in entered ? entered.password : undefined,
      )
    );
    const run = answer.data;
    if (!run) {
      const asks = isReauthenticationRequired(answer.problem);
      flushSync(() => {
        setBusy(false);
        setProblem(exportProblem(answer.problem));
        if (asks) setAsksPassword(true);
      });
      if (asks) form.querySelector<HTMLElement>("[name=password]")?.focus();
      return;
    }
    if ("password" in entered) {
      // The password renewed the session, so what the page remembers of it is
      // out of date.
      clearSessionCache();
      setAsksPassword(false);
    }
    setBusy(false);
    setMade((runs) => [
      run,
      ...runs.filter(({ exportId }) => exportId !== run.exportId),
    ]);
    setDone(`${peopleCount(run.manifest.rows.people.count)} exported.`);
    await download(run);
  };

  const runs = [
    ...made,
    ...(past.data?.exports ?? []).filter(({ exportId }) =>
      !made.some((run) => run.exportId === exportId)
    ),
  ];
  return (
    <>
      <form
        className="form section"
        method="post"
        onSubmit={(event) => void create(event)}
      >
        <fieldset className="options" disabled={busy}>
          <legend className="sr-only">What to export</legend>
          {EXPORT_FORMATS.map((choice) => (
            <label key={choice.id}>
              <input
                aria-describedby={`${id}-${choice.id}-note`}
                aria-labelledby={`${id}-${choice.id}`}
                checked={format === choice.id}
                name="format"
                onChange={() => setFormat(choice.id)}
                type="radio"
                value={choice.id}
              />
              <span>
                <b id={`${id}-${choice.id}`}>{choice.label}</b>
                <span className="row-note" id={`${id}-${choice.id}-note`}>
                  {choice.note}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="hint">
          Notes, relationships, photos, and files are in none of them.
        </p>
        <StepUpPassword required={asksPassword} />
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        <div className="form-actions">
          <Button disabled={busy} type="submit">
            {busy ? "Exporting…" : "Export"}
          </Button>
          <span className="sr-only" role="status">{done}</span>
        </div>
      </form>
      {past.status === "problem" || past.status === "unavailable"
        ? (
          <Failed onRetry={past.reload}>
            Your past exports didn’t load.
          </Failed>
        )
        : null}
      {runs.length === 0
        ? null
        : (
          <section aria-labelledby={`${id}-past`} className="section">
            <h2 id={`${id}-past`}>Past exports</h2>
            <p className="hint mb-3">Each file is kept for a week.</p>
            {lost ? <p className="problem mb-3" role="alert">{lost}</p> : null}
            <ul className="rows">
              {runs.map((run) => {
                const gone = goneBecause(run);
                return (
                  <li key={run.exportId}>
                    <div className="row-main">
                      <p className="row-title">{formatLabel(run.format)}</p>
                      <p className="row-note">
                        {run.status === "completed"
                          ? `${peopleCount(run.manifest.rows.people.count)} · `
                          : null}
                        <Ago instant={run.createdAt} member={member} />
                      </p>
                    </div>
                    <div className="row-end">
                      {gone ? <span className="small">{gone}</span> : (
                        <Button
                          onClick={() => void download(run)}
                          variant="ghost"
                        >
                          Download
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
    </>
  );
}

/** Mounts the page over the region `export.astro` drew. */
export function mountExports(root: ParentNode = document): () => void {
  const container = root.querySelector<HTMLElement>("[data-export-surface]");
  if (!container) return () => undefined;
  return mountIsland(container, EXPORTS_ISLAND, <ExportsPage />);
}
