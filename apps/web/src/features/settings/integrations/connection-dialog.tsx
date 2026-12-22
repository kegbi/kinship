/** Adding a connection: its name, its address, and how to sign in there. */

import { useRef, useState } from "react";
import {
  createDavSubscription,
  type DavSubscription,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { settle } from "../../../islands/core/index.ts";
import { addProblem } from "./integrations.ts";

export function ConnectionDialog(
  props: {
    readonly onAdded: (connection: DavSubscription) => void;
    readonly onClose: () => void;
    readonly workspaceId: string;
  },
) {
  const fields = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const add = async (data: FormData) => {
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const name = text("name");
    const remoteUrl = text("remoteUrl");
    const username = text("username");
    const password = String(data.get("password") ?? "");
    if (!name || !remoteUrl || !password) {
      setProblem("It needs a name, an address, and a password.");
      const missing = !name ? "name" : !remoteUrl ? "remoteUrl" : "password";
      fields.current?.querySelector<HTMLElement>(`[name="${missing}"]`)
        ?.focus();
      return;
    }
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      createDavSubscription({
        name,
        password,
        remoteUrl,
        ...(username ? { username } : {}),
      }, props.workspaceId)
    );
    setBusy(false);
    if (answer.data) props.onAdded(answer.data.subscription);
    else setProblem(addProblem(answer.problem));
  };

  return (
    <FormDialog
      busy={busy}
      onClose={props.onClose}
      onSave={(data) => void add(data)}
      problem={problem}
      saveLabel={busy ? "Adding…" : "Add connection"}
      title="Add a connection"
    >
      <div className="form" ref={fields}>
        <label>
          Name
          <input
            autoComplete="off"
            maxLength={100}
            name="name"
            placeholder="Work address book"
          />
        </label>
        <label>
          Address
          <input
            maxLength={2048}
            name="remoteUrl"
            placeholder="https://dav.example.com/contacts/"
            type="url"
          />
        </label>
        <div className="form-line">
          <label>
            User name
            <input autoComplete="off" maxLength={255} name="username" />
          </label>
          <label>
            Password
            <input
              autoComplete="new-password"
              maxLength={4096}
              name="password"
              type="password"
            />
          </label>
        </div>
      </div>
    </FormDialog>
  );
}
