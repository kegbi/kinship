/**
 * Resetting or deleting the workspace, for its owners. The page says what is
 * in it now; the server hands out a token for what it said, so nobody
 * confirms something they have not seen. Either asks for the exact words and,
 * some hours after signing in, for the password.
 */

import { useState } from "react";
import {
  deleteWorkspace,
  getWorkspaceLifecyclePreview,
  resetWorkspace,
  type WorkspaceLifecyclePreview,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { mountIsland, settle } from "../../../islands/core/index.ts";
import { clearActiveWorkspace } from "../../../lib/workspace-context.ts";
import { useOnDemand } from "../../../islands/core/on-demand.ts";
import {
  browserNavigate,
  type Navigate,
  resolveSettingsContext,
} from "../shared/context.ts";
import { useKeptApi } from "../shared/hooks.ts";
import {
  confirmationRefusal,
  isReauthenticationRequired,
} from "../shared/reauthentication.ts";
import type { TypedAnswer } from "../shared/typed-confirm.tsx";
import { counted, whatGoes } from "./workspace-danger.ts";

export const WORKSPACE_DANGER_ISLAND = "settings-workspace-danger";

interface Impact {
  readonly passwordRequired: boolean;
  readonly preview: WorkspaceLifecyclePreview;
  readonly workspaceId: string;
}

async function readImpact() {
  const context = await resolveSettingsContext({ stepUp: true });
  if (!context) throw new Error("No session answered.");
  const { passwordRequired = false, workspaceId } = context;
  const preview = await getWorkspaceLifecyclePreview(workspaceId);
  if (!preview.ok) return preview;
  const value: Impact = {
    passwordRequired,
    preview: preview.value,
    workspaceId,
  };
  return { ok: true, value } as const;
}

export function WorkspaceDanger(props: { readonly navigate: Navigate }) {
  const { data, reload, status } = useKeptApi(readImpact);
  const [action, setAction] = useState<"delete" | "reset">("reset");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [passwordAsked, setPasswordAsked] = useState(false);
  const [problem, setProblem] = useState("");
  const [TypedConfirm, loadQuestion] = useOnDemand(async () =>
    (await import("../shared/typed-confirm.tsx")).TypedConfirm
  );
  if (!data) {
    return status === "loading"
      ? <Loading lines={6} />
      : (
        <Failed onRetry={reload}>
          What is in this workspace could not be looked up.
        </Failed>
      );
  }

  const { preview, workspaceId } = data;
  const { counts, workspace } = preview;
  const resetting = action === "reset";

  const ask = (next: "delete" | "reset") => {
    loadQuestion();
    setAction(next);
    setProblem("");
    setOpen(true);
  };
  const run = async (typed: TypedAnswer) => {
    setBusy(true);
    setProblem("");
    const command = { ...typed, impactToken: preview.impactToken };
    const answer = await settle<{ readonly next: string }>(() =>
      resetting
        ? resetWorkspace(command, workspaceId)
        : deleteWorkspace(command, workspaceId)
    );
    if (answer.data) {
      clearActiveWorkspace();
      props.navigate(answer.data.next);
      return;
    }
    if (isReauthenticationRequired(answer.problem)) setPasswordAsked(true);
    // The numbers it was about are not the ones on the page any more.
    if (answer.problem?.code === "stale_impact_preview") reload();
    setProblem(confirmationRefusal(answer.problem, typed));
    setBusy(false);
  };

  return (
    <>
      <section aria-labelledby="reset" className="section">
        <h2 id="reset">Start over with an empty workspace</h2>
        <dl className="settings-fate">
          <dt>Goes</dt>
          <dd>{whatGoes(counts)}.</dd>
          <dt>Stays</dt>
          <dd>
            The workspace with its settings, its members and their preferences,
            and which sections a person’s page shows.
          </dd>
        </dl>
        <Button onClick={() => ask("reset")} variant="outline">
          Reset this workspace
        </Button>
      </section>
      <section aria-labelledby="delete" className="section">
        <h2 id="delete">Delete it for good</h2>
        <dl className="settings-fate">
          <dt>Goes</dt>
          <dd>
            All of that, and the workspace itself. {counts.members === 1
              ? "You can’t open it any more."
              : `Its ${
                counted(counts.members, "member", "members")
              } can’t open it any more.`}
          </dd>
          <dt>Stays</dt>
          <dd>
            A short record that it was deleted, and everyone’s account. Whoever
            is in no other workspace can’t sign in any more until someone
            invites them to one.
          </dd>
        </dl>
        <Button onClick={() => ask("delete")} variant="outline">
          Delete this workspace
        </Button>
      </section>
      {TypedConfirm
        ? (
          <TypedConfirm
            busy={busy}
            confirmLabel={resetting
              ? "Reset this workspace"
              : "Delete this workspace"}
            onCancel={() => setOpen(false)}
            onConfirm={(typed) => void run(typed)}
            open={open}
            passwordRequired={data.passwordRequired || passwordAsked}
            phrase={resetting
              ? preview.confirmations.resetWorkspace
              : preview.confirmations.deleteWorkspace}
            problem={problem}
            title={`${resetting ? "Reset" : "Delete"} ${workspace.name}?`}
          >
            <p>
              {counts.people > 0
                ? `${
                  counted(counts.people, "person", "people")
                } and everything about them are gone for good.`
                : "What is in it is gone for good."} {resetting
                ? "Everyone who is only in this workspace is signed out."
                : counts.members === 1
                ? "If you are in no other workspace, you can’t sign in any more."
                : "Everyone who is in no other workspace can’t sign in any more."}
            </p>
          </TypedConfirm>
        )
        : null}
    </>
  );
}

/** Mounts it over the lines `danger-zone.astro` drew. */
export function mountWorkspaceDanger(
  root: ParentNode = document,
  navigate: Navigate = browserNavigate,
): () => void {
  const container = root.querySelector<HTMLElement>("[data-settings-danger]");
  if (!container) return () => undefined;
  return mountIsland(
    container,
    WORKSPACE_DANGER_ISLAND,
    <WorkspaceDanger navigate={navigate} />,
  );
}
