/**
 * Making a token: its name, what it may do, and until when it works. One of
 * two ready-made choices is enough for most; the full list opens on request,
 * ticked as the choice before it was.
 */

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ApiTokenCreated,
  type ApiTokenScope,
  createApiToken,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { settle } from "../../../islands/core/index.ts";
import { type Member, todayOf } from "../../../lib/member.ts";
import { endOfDay } from "../../../lib/when.ts";
import { isReauthenticationRequired } from "../shared/reauthentication.ts";
import { StepUpPassword } from "../shared/step-up-password.tsx";
import { SCOPE_PRESETS, type ScopeChoice, scopeGroups } from "./api-access.ts";

/** Unlike most, a token sent for twice is made twice: it has no request key. */
const MAYBE_MADE =
  "The connection dropped before the answer came, so it may be made already without you having seen it. Close this and look: if it is in the list, revoke it and make another.";

export interface TokenDialogProps {
  /** The session is old enough for the server to want the password. */
  readonly asksPassword: boolean;
  readonly member: Member;
  readonly offered: readonly ApiTokenScope[];
  readonly onAsked: () => void;
  readonly onClose: () => void;
  readonly onCreated: (token: ApiTokenCreated, withPassword: boolean) => void;
  /** Nobody knows whether it was made. */
  readonly onLost: () => void;
}

export function TokenDialog(props: TokenDialogProps) {
  const { member, offered } = props;
  const id = useId();
  const fields = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState<string>(SCOPE_PRESETS[0]!.id);
  const [allowed, setAllowed] = useState<readonly ApiTokenScope[]>(() =>
    offered.filter((scope) => SCOPE_PRESETS[0]!.scopes.includes(scope))
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const today = todayOf(member);

  const refuse = (text: string, field?: string) => {
    flushSync(() => setProblem(text));
    fields.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
  };

  const create = async (data: FormData) => {
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const name = text("name");
    const until = text("until");
    const password = String(data.get("password") ?? "");
    if (!name) return refuse("Give it a name to know it by.", "name");
    if (allowed.length === 0) {
      return refuse("Choose at least one thing it may do.", "scopes");
    }
    if (until && until < today) {
      return refuse("Choose a day that is still to come.", "until");
    }
    const expiresAt = until
      ? endOfDay(until, member.effectiveTimezone)
      : undefined;
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      createApiToken({
        ...(expiresAt ? { expiresAt } : {}),
        name,
        ...(password ? { password } : {}),
        scopes: offered.filter((scope) => allowed.includes(scope)),
      }, member.workspaceId)
    );
    setBusy(false);
    if (answer.data) return props.onCreated(answer.data, password !== "");
    if (isReauthenticationRequired(answer.problem)) {
      flushSync(props.onAsked);
      refuse("Enter your password to go on.", "password");
    } else if (answer.problem) refuse(answer.problem.detail, "password");
    else {
      props.onLost();
      refuse(MAYBE_MADE);
    }
  };

  const option = (value: string, title: string, note: string) => (
    <label key={value}>
      <input
        aria-describedby={`${id}-${value}-note`}
        aria-labelledby={`${id}-${value}`}
        checked={choice === value}
        name="choice"
        onChange={() => {
          setChoice(value);
          const preset = SCOPE_PRESETS.find((preset) =>
            preset.id === value
          );
          if (preset) {
            setAllowed(
              offered.filter((scope) => preset.scopes.includes(scope)),
            );
          }
        }}
        type="radio"
        value={value}
      />
      <span>
        <b id={`${id}-${value}`}>{title}</b>
        <span className="row-note" id={`${id}-${value}-note`}>{note}</span>
      </span>
    </label>
  );

  return (
    <FormDialog
      busy={busy}
      onClose={props.onClose}
      onSave={(data) => void create(data)}
      problem={problem}
      saveLabel={busy ? "Creating…" : "Create token"}
      title="Create a token"
    >
      <div className="form" ref={fields}>
        <label>
          Name
          <input
            autoComplete="off"
            maxLength={100}
            name="name"
            placeholder="The app or assistant that will use it"
          />
        </label>
        <fieldset className="options">
          <legend>What it may do</legend>
          {SCOPE_PRESETS.map((preset) =>
            option(preset.id, preset.label, preset.detail)
          )}
          {option("chosen", "Only what I choose", "Pick from the full list.")}
        </fieldset>
        {choice === "chosen"
          ? scopeGroups(offered).map((group) => (
            <fieldset className="scope-group" key={group.id}>
              <legend>{group.title}</legend>
              {group.choices.map((scope) => (
                <Permission
                  allowed={(allowed as readonly string[]).includes(scope.scope)}
                  id={`${id}-${scope.scope}`}
                  key={scope.scope}
                  onChange={(allow) =>
                    setAllowed((now) =>
                      allow
                        ? [...now, scope.scope as ApiTokenScope]
                        : now.filter((other) => other !== scope.scope)
                    )}
                  scope={scope}
                />
              ))}
            </fieldset>
          ))
          : null}
        <label>
          Until
          <input
            aria-describedby={`${id}-until`}
            min={today}
            name="until"
            type="date"
          />
          <span className="hint" id={`${id}-until`}>
            Works through that day. Leave it empty for no end.
          </span>
        </label>
        <StepUpPassword required={props.asksPassword} />
      </div>
    </FormDialog>
  );
}

function Permission(
  props: {
    readonly allowed: boolean;
    readonly id: string;
    readonly onChange: (allow: boolean) => void;
    readonly scope: ScopeChoice;
  },
) {
  const { id, scope } = props;
  return (
    <label>
      <input
        aria-describedby={`${id}-note`}
        aria-labelledby={id}
        checked={props.allowed}
        name="scopes"
        onChange={(event) => props.onChange(event.currentTarget.checked)}
        type="checkbox"
        value={scope.scope}
      />
      <span>
        <span className="item-title" id={id}>{scope.label}</span>
        <span className="row-note" id={`${id}-note`}>{scope.detail}</span>
      </span>
    </label>
  );
}
