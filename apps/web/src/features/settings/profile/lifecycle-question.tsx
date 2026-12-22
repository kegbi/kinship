/**
 * What leaving a workspace or deleting the account would do, and the words
 * that confirm it; or what has to happen before either is possible.
 */

import type { PersonalLifecyclePreview } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Dialog, DialogContent, DialogHead } from "@/components/ui/dialog.tsx";
import { type TypedAnswer, TypedConfirm } from "../shared/typed-confirm.tsx";
import {
  type LifecycleAction,
  lifecycleBlockers,
  lifecycleWords,
  named,
} from "./personal-lifecycle.ts";

/** What the server said this would do, when it was last asked. */
export interface Impact {
  readonly action: LifecycleAction;
  readonly passwordRequired: boolean;
  readonly preview: PersonalLifecyclePreview;
  readonly workspaceId: string;
}

export function LifecycleQuestion(
  props: {
    readonly busy: boolean;
    readonly impact: Impact;
    readonly onCancel: () => void;
    readonly onConfirm: (typed: TypedAnswer) => void;
    readonly open: boolean;
    readonly problem: string;
  },
) {
  const { action, passwordRequired, preview, workspaceId } = props.impact;
  const { deleteIdentity, leaveWorkspace } = preview.confirmations;
  const leaving = action === "leave";
  const blockers = lifecycleBlockers(action, preview, workspaceId);
  const held = blockers.length > 0;
  // The settings open for the workspace that is open, whichever is meant.
  const here = blockers.length === 1 && blockers[0]!.id === workspaceId;
  const { text, title } = lifecycleWords(action, preview, workspaceId);
  return (
    <>
      <Dialog
        onOpenChange={(open) => open || props.onCancel()}
        open={props.open && held}
      >
        <DialogContent>
          <DialogHead
            title={leaving ? "You can’t leave yet" : "You can’t do this yet"}
          />
          <p>
            You are the only owner of {named(blockers)}. {here
              ? (
                <>
                  Make someone else an owner first, in{" "}
                  <a href="/app/settings/members">Members</a>.
                </>
              )
              : `Switch to ${
                blockers.length === 1 ? "it" : "each of them"
              } and make someone else an owner first, in Members.`}
          </p>
          {here && !leaving
            ? (
              <p className="mt-3">
                With nobody to hand it to, your account has to stay, but you can
                empty the workspace in its{" "}
                <a href="/app/settings/workspace/danger-zone">danger zone</a>.
              </p>
            )
            : null}
        </DialogContent>
      </Dialog>
      <TypedConfirm
        busy={props.busy}
        confirmLabel={leaving ? "Leave this workspace" : "Delete your account"}
        onCancel={props.onCancel}
        onConfirm={props.onConfirm}
        open={props.open && !held}
        passwordRequired={passwordRequired}
        phrase={leaving ? leaveWorkspace : deleteIdentity}
        problem={props.problem}
        title={title}
      >
        <p>{text}</p>
      </TypedConfirm>
    </>
  );
}
