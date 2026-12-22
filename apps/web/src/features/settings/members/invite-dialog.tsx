/** Asks for the address and the role of someone to invite. */

import { useRef, useState } from "react";
import { createWorkspaceInvitation } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { settle } from "../../../islands/core/index.ts";
import { Segments } from "../form/segments.tsx";
import { invitationRefusal } from "./members.ts";

export function InviteDialog(
  props: {
    readonly onClose: () => void;
    /** No answer came, so there may be a new invitation or not. */
    readonly onLost: () => void;
    readonly onSent: (email: string) => void;
    readonly workspaceId: string;
  },
) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const address = useRef<HTMLInputElement>(null);

  const send = async (fields: FormData) => {
    const email = String(fields.get("email")).trim().toLowerCase();
    const role = fields.get("role") === "admin" ? "admin" : "member";
    if (!address.current!.checkValidity()) {
      setProblem("That doesn’t look like an email address.");
      address.current!.focus();
      return;
    }
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      createWorkspaceInvitation({ email, role }, props.workspaceId)
    );
    if (answer.status === "ready") return props.onSent(email);
    setBusy(false);
    setProblem(invitationRefusal(answer.problem));
    if (!answer.problem) props.onLost();
  };

  return (
    <FormDialog
      busy={busy}
      onClose={props.onClose}
      onSave={(fields) => void send(fields)}
      problem={problem}
      saveLabel="Send invitation"
      title="Invite someone"
    >
      <div className="settings-field">
        <label htmlFor="invite-email">Email</label>
        <input
          aria-describedby="invite-email-hint"
          autoComplete="off"
          id="invite-email"
          maxLength={254}
          name="email"
          ref={address}
          required
          type="email"
        />
        <p className="hint" id="invite-email-hint">
          They get a link that works once, for seven days, and only for this
          address.
        </p>
      </div>
      <Segments
        hint="Admins also manage members, lists, imports, and exports."
        id="invite-role"
        input={(value) => ({
          defaultChecked: value === "member",
          name: "role",
        })}
        label="Role"
        options={[["member", "Member"], ["admin", "Admin"]]}
      />
    </FormDialog>
  );
}
