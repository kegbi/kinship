/** What is asked before someone loses something they have. */

import { useState } from "react";
import type { ManagedMember } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import type { Invitation, Role } from "./members.ts";

/** An invitation to take back, or a member to suspend or give another role. */
export type Question =
  | { readonly invitation: Invitation }
  | { readonly member: ManagedMember; readonly role?: Role };

function wording(
  question: Question,
): { readonly confirm: string; readonly text: string; readonly title: string } {
  if ("invitation" in question) {
    return {
      confirm: "Take it back",
      text: `The link ${question.invitation.email} was sent stops working.`,
      title: "Take this invitation back?",
    };
  }
  const { member, role } = question;
  if (!role) {
    return {
      confirm: "Suspend",
      text:
        "They can’t open this workspace until you let them back in. What they wrote stays, and invitations they sent stop working.",
      title: `Suspend ${member.name || member.email}?`,
    };
  }
  if (role === "owner") {
    return {
      confirm: "Make them an owner",
      text:
        "They can then do everything you can, also change your own role or delete the workspace.",
      title: `Make ${member.name || member.email} an owner?`,
    };
  }
  return {
    confirm: role === "admin" ? "Become an admin" : "Become a member",
    text: `You can’t undo this yourself: only ${
      member.role === "owner" ? "another owner" : "an owner or another admin"
    } can make you ${member.role === "owner" ? "an owner" : "an admin"} again.${
      role === "member" ? " Members don’t see the workspace’s settings." : ""
    }`,
    title: `Stop being ${member.role === "owner" ? "an owner" : "an admin"}?`,
  };
}

export function MemberQuestion(
  props: {
    readonly busy: boolean;
    readonly onCancel: () => void;
    readonly onConfirm: (question: Question) => void;
    readonly problem: string;
    /** Nothing while nothing is asked. */
    readonly question: Question | undefined;
  },
) {
  // The words stay while the dialog closes.
  const [last, setLast] = useState(props.question);
  if (props.question && props.question !== last) setLast(props.question);
  if (!last) return null;
  const words = wording(last);
  return (
    <ConfirmDialog
      busy={props.busy}
      confirmLabel={words.confirm}
      onCancel={props.onCancel}
      onConfirm={() => props.onConfirm(last)}
      open={props.question !== undefined}
      problem={props.problem || undefined}
      title={words.title}
    >
      {words.text}
    </ConfirmDialog>
  );
}
