/**
 * The workspace danger zone's state (GAP-033): the current impact of
 * resetting or deleting the workspace, and which action is in flight. A pure
 * reducer; `workspace-danger.tsx` renders it.
 *
 * Both actions stay disabled until the impact is shown, and both forms are
 * withdrawn when no owner session or no impact can be confirmed.
 */

import type { WorkspaceLifecyclePreview } from "../../../../../../packages/contracts/generated/auth-client.ts";

export type DangerAction = "reset" | "delete";

export interface DangerState {
  /**
   * Whether the forms draw the current-password field (REL-137): shown until
   * the session says it has just authenticated, and once the server asks.
   */
  readonly passwordRequired: boolean;
  readonly phase: "loading" | "ready" | "withdrawn";
  readonly preview: WorkspaceLifecyclePreview | undefined;
  readonly workspaceId: string | undefined;
  readonly status: string;
  readonly busy: DangerAction | undefined;
}

export type DangerEvent =
  | {
    readonly type: "loaded";
    readonly passwordRequired: boolean;
    readonly preview: WorkspaceLifecyclePreview;
    readonly workspaceId: string;
  }
  | { readonly type: "withdrawn"; readonly message: string }
  | { readonly type: "submitting"; readonly action: DangerAction }
  | {
    readonly type: "refused";
    readonly message: string;
    /** The server asked for the password: draw the field. */
    readonly passwordRequired?: boolean;
  };

export const initialDanger: DangerState = {
  busy: undefined,
  passwordRequired: true,
  phase: "loading",
  preview: undefined,
  status: "Loading current impact…",
  workspaceId: undefined,
};

export function dangerReducer(
  state: DangerState,
  event: DangerEvent,
): DangerState {
  switch (event.type) {
    case "loaded":
      return {
        ...state,
        passwordRequired: event.passwordRequired,
        phase: "ready",
        preview: event.preview,
        status: "Current impact loaded. Review it before confirming.",
        workspaceId: event.workspaceId,
      };
    case "withdrawn":
      return { ...state, phase: "withdrawn", status: event.message };
    case "submitting":
      return {
        ...state,
        busy: event.action,
        status: "Reauthenticating and revalidating current impact…",
      };
    case "refused":
      return {
        ...state,
        busy: undefined,
        passwordRequired: state.passwordRequired ||
          event.passwordRequired === true,
        status: event.message,
      };
  }
}

/** A count's name as the impact list shows it: `journalPosts` → `journal posts`. */
export function countLabel(name: string): string {
  return name.replace(/([A-Z])/g, " $1").toLowerCase();
}
