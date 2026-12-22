/**
 * Integrations: the address books (CardDAV) and task lists (CalDAV) people and
 * tasks come in from. A connection is added in a dialog, syncs when somebody
 * asks it to, and is turned off for good from its menu. One thing runs at a
 * time, and the password never comes back to the page.
 */

import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type DavSubscription,
  disableDavSubscription,
  getDavSubscriptions,
  synchronizeDavSubscription,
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
import { Ago } from "../ago.tsx";
import { useOnDemand } from "../../../islands/core/on-demand.ts";
import { RowMenu } from "../row-menu.tsx";
import { focusRow } from "../shared/hooks.ts";
import { connectionProblem, syncProblem } from "./integrations.ts";

export const INTEGRATIONS_ISLAND = "settings-integrations";

export function Integrations() {
  const member = useMember();
  if (member === "failed") return <Failed>This page didn’t load.</Failed>;
  return member ? <Connections member={member} /> : <Loading />;
}

function Connections({ member }: { readonly member: Member }) {
  const { workspaceId } = member;
  const read = useApi(
    useCallback(() => getDavSubscriptions(workspaceId), [workspaceId]),
  );
  // What the page changed since it read them.
  const [kept, keep] = useState<readonly DavSubscription[] | undefined>();
  const [adding, setAdding] = useState(false);
  const [ConnectionDialog, askForDialog] = useOnDemand(async () =>
    (await import("./connection-dialog.tsx")).ConnectionDialog
  );
  const list = useRef<HTMLUListElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const [syncing, setSyncing] = useState("");
  const [problem, setProblem] = useState<
    { readonly id: string; readonly text: string } | undefined
  >();

  if (read.status === "loading" || read.status === "idle") return <Loading />;
  if (!read.data) {
    return <Failed onRetry={read.reload}>Your connections didn’t load.</Failed>;
  }
  const { subscriptions } = read.data;
  const connections = kept ?? subscriptions;
  const replace = (changed: DavSubscription) =>
    keep((now = subscriptions) =>
      now.map((one) => one.id === changed.id ? changed : one)
    );

  const sync = async ({ id }: DavSubscription) => {
    setProblem(undefined);
    setSyncing(id);
    const answer = await settle(() =>
      synchronizeDavSubscription(id, workspaceId)
    );
    setSyncing("");
    if (answer.data) replace(answer.data.subscription);
    else setProblem({ id, text: connectionProblem(answer.problem) });
  };
  const turnOff = async (
    { id }: DavSubscription,
  ): Promise<string | undefined> => {
    setProblem(undefined);
    const answer = await settle(() => disableDavSubscription(id, workspaceId));
    if (!answer.data) return connectionProblem(answer.problem);
    const { subscription } = answer.data;
    flushSync(() => replace(subscription));
    const row = connections.findIndex((one) => one.id === id);
    focusRow(list.current, row, add.current);
    return undefined;
  };

  return (
    <>
      <p className="mb-6 max-w-[64ch]">
        Bring in people from another address book (CardDAV) or tasks from
        another app (CalDAV). They come in when you sync; nothing is sent back.
      </p>
      {connections.length === 0
        ? null
        : (
          <ul aria-label="Connections" className="rows mb-6" ref={list}>
            {connections.map((connection) => {
              const { id, isActive, lastSyncedAt, name } = connection;
              const trouble = problem?.id === id
                ? problem.text
                : isActive
                ? syncProblem(connection)
                : undefined;
              return (
                <li key={id}>
                  <div className="row-main">
                    <p className="row-title">{name}</p>
                    <p className="row-note">{connection.remoteUrl}</p>
                    <p className="row-note" role="status">
                      {syncing === id
                        ? "Syncing…"
                        : !isActive
                        ? "Turned off"
                        : trouble
                        ? <span className="late">{trouble}</span>
                        : lastSyncedAt
                        ? (
                          <>
                            Synced{" "}
                            <Ago instant={lastSyncedAt} member={member} />
                          </>
                        )
                        : "Not synced yet"}
                    </p>
                  </div>
                  {isActive
                    ? (
                      <div className="row-end">
                        <Button
                          disabled={syncing !== ""}
                          focusableWhenDisabled
                          onClick={() => void sync(connection)}
                          size="small"
                          variant="outline"
                        >
                          Sync now
                        </Button>
                        <RowMenu
                          act="Turn off"
                          disabled={syncing !== ""}
                          name={name}
                          onEnd={() => turnOff(connection)}
                        >
                          Nothing more comes in from it, and to use it again you
                          add it again. The people and tasks it brought stay.
                        </RowMenu>
                      </div>
                    )
                    : null}
                </li>
              );
            })}
          </ul>
        )}
      <Button
        onClick={() => {
          setAdding(true);
          askForDialog();
        }}
        ref={add}
        variant={connections.length === 0 ? "default" : "outline"}
      >
        Add a connection
      </Button>
      {adding && ConnectionDialog
        ? (
          <ConnectionDialog
            onAdded={(added) => {
              keep((now = subscriptions) => [...now, added]);
              setAdding(false);
            }}
            onClose={() => setAdding(false)}
            workspaceId={workspaceId}
          />
        )
        : null}
    </>
  );
}

/** Mounts the page over the region `integrations.astro` drew. */
export function mountIntegrations(root: ParentNode = document): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-integrations-surface]",
  );
  if (!container) return () => undefined;
  return mountIsland(container, INTEGRATIONS_ISLAND, <Integrations />);
}
