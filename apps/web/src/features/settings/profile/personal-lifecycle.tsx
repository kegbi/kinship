/**
 * The end of the profile page: leaving this workspace, and deleting the
 * account. Pressing either reads what it would do right now, then asks for
 * the exact words and, some hours after signing in, for the password. The
 * server checks all of it again; a refusal says why and keeps what was typed.
 */

import { useState } from "react";
import {
  deletePersonalIdentity,
  getPersonalLifecyclePreview,
  leaveCurrentWorkspace,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { mountIsland, settle } from "../../../islands/core/index.ts";
import {
  clearActiveWorkspace,
  setActiveWorkspace,
} from "../../../lib/workspace-context.ts";
import { useOnDemand } from "../../../islands/core/on-demand.ts";
import {
  browserNavigate,
  type Navigate,
  resolveSettingsContext,
} from "../shared/context.ts";
import { useAddressedControl } from "../shared/hooks.ts";
import {
  confirmationRefusal,
  isReauthenticationRequired,
} from "../shared/reauthentication.ts";
import type { TypedAnswer } from "../shared/typed-confirm.tsx";
import type { Impact } from "./lifecycle-question.tsx";
import type { LifecycleAction } from "./personal-lifecycle.ts";

export const PERSONAL_LIFECYCLE_ISLAND = "settings-personal-lifecycle";

const UNREAD =
  "This could not be looked up. Check your connection and try again.";

export function PersonalLifecycle(props: { readonly navigate: Navigate }) {
  const [impact, setImpact] = useState<Impact | undefined>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [LifecycleQuestion, loadQuestion] = useOnDemand(async () =>
    (await import("./lifecycle-question.tsx")).LifecycleQuestion
  );
  useAddressedControl(true);

  const ask = async (action: LifecycleAction) => {
    loadQuestion();
    setBusy(true);
    setProblem("");
    const context = await resolveSettingsContext({ stepUp: true });
    const answer = context
      ? await settle(() => getPersonalLifecyclePreview(context.workspaceId))
      : undefined;
    setBusy(false);
    if (!context || !answer?.data) {
      setProblem(UNREAD);
      return;
    }
    setImpact({
      action,
      passwordRequired: context.passwordRequired === true,
      preview: answer.data,
      workspaceId: context.workspaceId,
    });
    setOpen(true);
  };

  const run = async (
    { action, workspaceId }: Impact,
    typed: TypedAnswer,
  ) => {
    setBusy(true);
    setProblem("");
    const answer = await settle<
      { readonly next: string; readonly nextWorkspaceId?: string }
    >(() =>
      action === "leave"
        ? leaveCurrentWorkspace(typed, workspaceId)
        : deletePersonalIdentity(typed, workspaceId)
    );
    if (answer.data) {
      const { next, nextWorkspaceId } = answer.data;
      if (nextWorkspaceId) setActiveWorkspace(nextWorkspaceId);
      else clearActiveWorkspace();
      props.navigate(next);
      return;
    }
    if (isReauthenticationRequired(answer.problem)) {
      setImpact((asked) => asked && { ...asked, passwordRequired: true });
    }
    setProblem(confirmationRefusal(answer.problem, typed));
    setBusy(false);
  };

  return (
    <>
      <div className="settings-end">
        <Button
          disabled={busy}
          focusableWhenDisabled
          id="leave-workspace"
          onClick={() => void ask("leave")}
          variant="outline"
        >
          Leave this workspace
        </Button>
        <Button
          disabled={busy}
          focusableWhenDisabled
          id="delete-account"
          onClick={() => void ask("delete")}
          variant="outline"
        >
          Delete your account
        </Button>
        {problem && !open
          ? <p className="problem" role="alert">{problem}</p>
          : null}
      </div>
      {impact && LifecycleQuestion
        ? (
          <LifecycleQuestion
            busy={busy}
            impact={impact}
            onCancel={() => {
              setOpen(false);
              setProblem("");
            }}
            onConfirm={(typed) => void run(impact, typed)}
            open={open}
            problem={problem}
          />
        )
        : null}
    </>
  );
}

/** Mounts it over the end of the page `profile.astro` drew. */
export function mountPersonalLifecycle(
  root: ParentNode = document,
  navigate: Navigate = browserNavigate,
): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-settings-lifecycle]",
  );
  if (!container) return () => undefined;
  return mountIsland(
    container,
    PERSONAL_LIFECYCLE_ISLAND,
    <PersonalLifecycle navigate={navigate} />,
  );
}
