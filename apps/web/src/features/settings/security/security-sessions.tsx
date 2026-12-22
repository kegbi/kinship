/**
 * Where the member is signed in, and until when. Signing another browser out
 * takes its row away; signing this one out leaves the page. A session that is
 * gone already counts as signed out.
 */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  listMemberSessions,
  revokeMemberSession,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { mountIsland, settle, useApi } from "../../../islands/core/index.ts";
import { loadMember } from "../../../lib/member.ts";
import { Ago, Until } from "../ago.tsx";
import { browserNavigate, type Navigate } from "../shared/context.ts";
import { focusRow } from "../shared/hooks.ts";
import { deviceName, sessionAddress } from "./security-sessions.ts";

export const SECURITY_SESSIONS_ISLAND = "settings-security";

async function readSessions() {
  const member = await loadMember();
  if (!member) throw new Error("No session answered.");
  const listed = await listMemberSessions(member.workspaceId);
  return listed.ok
    ? { ok: true, value: { member, sessions: listed.value.sessions } } as const
    : listed;
}

export function SecuritySessions(props: { readonly navigate: Navigate }) {
  const { data, reload, status } = useApi(readSessions);
  const [ended, setEnded] = useState<readonly string[]>([]);
  const [ending, setEnding] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState("");
  const list = useRef<HTMLUListElement>(null);
  if (status === "loading") return <Loading />;
  if (!data) {
    return <Failed onRetry={reload}>Your sessions could not be loaded.</Failed>;
  }

  const { member } = data;
  const sessions = data.sessions.filter(({ id }) => !ended.includes(id));
  const elsewhere = sessions.filter(({ current }) => !current);

  const signOut = async (ids: readonly string[]) => {
    const row = sessions.findIndex(({ id }) => id === ids[0]);
    setProblem("");
    setEnding(ids);
    for (const id of ids) {
      const answer = await settle(() =>
        revokeMemberSession(id, member.workspaceId)
      );
      if (answer.data?.current) return props.navigate("/auth/sign-in");
      if (answer.status !== "ready" && answer.problem?.status !== 404) {
        setEnding([]);
        setProblem(
          answer.problem
            ? "That browser is still signed in. Try again."
            : "The connection dropped before the answer came, so that browser may be signed out already. Try again to be sure.",
        );
        return;
      }
      setEnded((before) => [...before, id]);
    }
    flushSync(() => setEnding([]));
    focusRow(list.current, row);
  };

  return (
    <>
      <ul aria-label="Where you are signed in" className="rows" ref={list}>
        {sessions.map((session) => {
          const name = deviceName(session.userAgent);
          const address = sessionAddress(session);
          return (
            <li key={session.id}>
              <div className="row-main">
                <p className="row-title" title={session.userAgent}>
                  {name}
                  {session.current
                    ? <span className="tag ml-2">This one</span>
                    : null}
                </p>
                <p className="row-note">
                  {session.current ? "Active now" : (
                    <>
                      Last active{" "}
                      <Ago instant={session.lastSeenAt} member={member} />
                    </>
                  )}
                  {address ? `, from ${address}` : null}
                  {" · signed in until "}
                  <Until instant={session.expiresAt} member={member} />
                </p>
              </div>
              <Button
                aria-label={`Sign out ${name}${
                  session.current ? ", this one" : ""
                }`}
                disabled={ending.length > 0}
                focusableWhenDisabled
                onClick={() => void signOut([session.id])}
                size="small"
                variant="outline"
              >
                Sign out
              </Button>
            </li>
          );
        })}
      </ul>
      {problem ? <p className="problem mt-3" role="alert">{problem}</p> : null}
      {elsewhere.length > 0
        ? (
          <div className="settings-end">
            <Button
              disabled={ending.length > 0}
              focusableWhenDisabled
              onClick={() => void signOut(elsewhere.map(({ id }) => id))}
              variant="outline"
            >
              Sign out everywhere else
            </Button>
          </div>
        )
        : null}
    </>
  );
}

/** Mounts the sessions over the lines `security.astro` drew. */
export function mountSecuritySettings(
  root: ParentNode = document,
  navigate: Navigate = browserNavigate,
): () => void {
  const container = root.querySelector<HTMLElement>("[data-settings-security]");
  if (!container) return () => undefined;
  return mountIsland(
    container,
    SECURITY_SESSIONS_ISLAND,
    <SecuritySessions navigate={navigate} />,
  );
}
