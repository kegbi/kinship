/**
 * API access: the tokens other apps and assistants use here, making one, and
 * how an AI assistant connects with it. Owners and admins see every token of
 * the workspace, whoever made it, and can revoke any.
 *
 * A new token is shown once and lives only in this page's memory; while it is
 * shown, the assistant's setup has it filled in.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ApiTokenListEntry,
  type ApiTokenRecord,
  getApiTokens,
  revokeApiToken,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  mountIsland,
  settle,
  UNSURE,
  useApi,
  useMember,
} from "../../../islands/core/index.ts";
import { chevronDownIcon } from "../../../lib/icons.ts";
import type { Member } from "../../../lib/member.ts";
import { clearSessionCache } from "../../../lib/workspace-context.ts";
import { Ago, Until } from "../ago.tsx";
import { CopyButton, CopyField, ShownOnce } from "../copy.tsx";
import { useOnDemand } from "../../../islands/core/on-demand.ts";
import { RowMenu } from "../row-menu.tsx";
import { resolveSettingsContext } from "../shared/context.ts";
import { focusRow } from "../shared/hooks.ts";
import {
  agentConfigurations,
  configurationBlocks,
  mayDo,
  mcpEndpoint,
  TOKEN_PLACEHOLDER,
} from "./api-access.ts";

export const API_ACCESS_ISLAND = "settings-api-access";

/** One made just now does not say by whom: that is who is reading. */
type Token = ApiTokenRecord & Partial<Pick<ApiTokenListEntry, "issuer">>;

/** Whether it was not revoked and has not run out. */
const works = ({ expiresAt, revokedAt }: Token) =>
  !revokedAt && !(expiresAt && Date.parse(expiresAt) <= Date.now());

export function ApiAccess() {
  const member = useMember();
  if (member === "failed") return <Failed>This page didn’t load.</Failed>;
  return member ? <Tokens member={member} /> : <Loading />;
}

function Tokens({ member }: { readonly member: Member }) {
  const { workspaceId } = member;
  const read = useApi(
    useCallback(() => getApiTokens(workspaceId), [workspaceId]),
  );
  // What the page changed since it read them.
  const [kept, keep] = useState<readonly Token[] | undefined>();
  const [asksPassword, setAsksPassword] = useState(false);
  const [creating, setCreating] = useState(false);
  const [TokenDialog, askForDialog] = useOnDemand(async () =>
    (await import("./token-dialog.tsx")).TokenDialog
  );
  const [secret, setSecret] = useState("");
  const [said, setSaid] = useState("");
  const create = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    void resolveSettingsContext({ stepUp: true }).then((context) =>
      setAsksPassword(context?.passwordRequired === true)
    );
  }, []);

  if (read.status === "loading" || read.status === "idle") return <Loading />;
  if (!read.data) {
    return <Failed onRetry={read.reload}>Your tokens didn’t load.</Failed>;
  }
  const { records } = read.data;
  const tokens = kept ?? records;
  const working = tokens.filter(works);
  const ended = tokens.filter((token) => !works(token));

  const revoke = async (token: Token) => {
    const answer = await settle(() => revokeApiToken(token.id, workspaceId));
    if (!answer.data) return answer.problem?.detail ?? UNSURE;
    const { record } = answer.data;
    flushSync(() => {
      keep((now = records) =>
        now.map((one) => one.id === token.id ? { ...one, ...record } : one)
      );
      setSaid(`${token.name} doesn’t work any more.`);
    });
    focusRow(list.current, working.indexOf(token), create.current);
  };

  return (
    <>
      <p className="mb-6 max-w-[64ch]">
        Another app or an AI assistant can work in this workspace with a token
        you make for it: as you, and only as far as you allow. The{" "}
        <a href="/docs/api">API reference</a> says what is possible.
      </p>
      {working.length === 0
        ? null
        : (
          <ul aria-label="Tokens" className="rows mb-6" ref={list}>
            {working.map((token) => (
              <li key={token.id}>
                <div className="row-main">
                  <p className="row-title">{token.name}</p>
                  <p className="row-note">{mayDo(token.scopes)}</p>
                  <p className="row-note">
                    {token.lastUsedAt
                      ? (
                        <>
                          Used{" "}
                          <Ago instant={token.lastUsedAt} member={member} />
                        </>
                      )
                      : "Not used yet"}
                    {token.expiresAt
                      ? (
                        <>
                          {" · until "}
                          <Until instant={token.expiresAt} member={member} />
                        </>
                      )
                      : " · no end date"}
                    {madeBy(token)}
                  </p>
                </div>
                <div className="row-end">
                  <RowMenu
                    act="Revoke"
                    name={token.name}
                    onEnd={() => revoke(token)}
                  >
                    Whatever uses it stops working at once. This can’t be
                    undone.
                  </RowMenu>
                </div>
              </li>
            ))}
          </ul>
        )}
      <div className="section">
        {secret
          ? (
            <ShownOnce
              label="Token"
              onDone={() => {
                flushSync(() => setSecret(""));
                create.current?.focus();
              }}
              title="Copy your token now"
              value={secret}
              what="the token"
            >
              It is shown only this once. Whoever has it can do what it allows,
              so keep it like a password.
            </ShownOnce>
          )
          : (
            <Button
              onClick={() => {
                setCreating(true);
                askForDialog();
              }}
              ref={create}
              variant={working.length === 0 ? "default" : "outline"}
            >
              Create a token
            </Button>
          )}
        {ended.length === 0 ? null : (
          <details className="folded mt-3">
            <summary className="add-more">
              Tokens that no longer work
              <Icon path={chevronDownIcon} />
            </summary>
            <ul className="rows">
              {ended.map((token) => (
                <li key={token.id}>
                  <div className="row-main">
                    <p className="row-title">{token.name}</p>
                    <p className="row-note">
                      {token.revokedAt ? "Revoked " : "Ended "}
                      <Ago
                        instant={token.revokedAt ?? token.expiresAt!}
                        member={member}
                      />
                      {madeBy(token)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <Assistants token={secret} />
      <p className="sr-only" role="status">{said}</p>
      {creating && TokenDialog
        ? (
          <TokenDialog
            asksPassword={asksPassword}
            member={member}
            offered={read.data.scopes}
            onAsked={() => setAsksPassword(true)}
            onClose={() => setCreating(false)}
            onLost={() =>
              void settle(() => getApiTokens(workspaceId)).then(({ data }) =>
                data && keep(data.records)
              )}
            onCreated={(created, withPassword) => {
              if (withPassword) {
                // The password renewed the session, so what the page remembers
                // of it is out of date.
                clearSessionCache();
                setAsksPassword(false);
              }
              keep((now = records) => [created.record, ...now]);
              setSecret(created.secret);
              setCreating(false);
            }}
          />
        )
        : null}
    </>
  );
}

function madeBy({ issuer }: Token) {
  if (!issuer) return null;
  return (
    <>
      {" · made by "}
      <span title={issuer.email}>{issuer.name.trim() || issuer.email}</span>
    </>
  );
}

/** Where an assistant connects, and its setup, ready to paste. */
function Assistants({ token }: { readonly token: string }) {
  const id = useId();
  const endpoint = mcpEndpoint(globalThis.location.origin);
  const setups = configurationBlocks(
    agentConfigurations(endpoint, token || undefined),
  );
  return (
    <section aria-labelledby={id} className="section">
      <h2 id={id}>Connect an AI assistant</h2>
      <p className="mb-3 max-w-[64ch]">
        An assistant that can use MCP connects to this address with a token. The
        {" "}
        <a href="/docs/mcp">guide</a> lists everything it can do.
      </p>
      <CopyField label="Address" value={endpoint} what="the address" />
      {setups.map(({ heading, name, text }) => (
        <details className="folded" key={name} open={token !== ""}>
          <summary className="add-more">
            Setup for {heading === "Claude Code" ? heading : "other assistants"}
            <Icon path={chevronDownIcon} />
          </summary>
          <pre aria-label={name}><code>{text}</code></pre>
          <div className="form-actions">
            <CopyButton text={text} what={name} />
            {token ? null : (
              <span className="hint">
                Put your token where it says <code>{TOKEN_PLACEHOLDER}</code>.
              </span>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}

/** Mounts the page over the region `api.astro` drew. */
export function mountApiAccess(root: ParentNode = document): () => void {
  const container = root.querySelector<HTMLElement>("[data-api-surface]");
  if (!container) return () => undefined;
  return mountIsland(container, API_ACCESS_ISLAND, <ApiAccess />);
}
