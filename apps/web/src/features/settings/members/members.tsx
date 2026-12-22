/**
 * Who is in this workspace, and who was asked to join. A row's menu changes
 * what someone may do; inviting someone opens a dialog. The lists are read
 * again after every change, because suspending someone also ends the
 * invitations they sent.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  createWorkspaceInvitation,
  getWorkspaceMembers,
  listManagedMembers,
  type ManagedMember,
  revokeWorkspaceInvitation,
  updateManagedMember,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { Action } from "@/components/ui/action-menu.tsx";
import { Actions } from "@/components/ui/actions.tsx";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  MAYBE_DONE,
  mountIsland,
  settle,
  type Settled,
  toast,
} from "../../../islands/core/index.ts";
import { type Member, memberOf, todayOf } from "../../../lib/member.ts";
import { nameInitials } from "../../../lib/person-name.ts";
import { aheadWords, dayOf } from "../../../lib/when.ts";
import {
  clearSessionCache,
  resolveWorkspaceSession,
} from "../../../lib/workspace-context.ts";
import { Ago } from "../ago.tsx";
import { useOnDemand } from "../../../islands/core/on-demand.ts";
import { browserNavigate, type Navigate } from "../shared/context.ts";
import { focusRow, useAddressedControl, useKeptApi } from "../shared/hooks.ts";
import type { Question } from "./member-question.tsx";
import { type Invitation, memberActions, type Role, ROLES } from "./members.ts";

export const MEMBERS_ISLAND = "settings-members";

const BEHIND =
  "This was changed meanwhile. Look at it as it is now, then choose again.";

interface Lists {
  readonly invitations: readonly Invitation[];
  readonly members: readonly ManagedMember[];
  readonly reader: Member;
  /** Which of the members is the one reading. */
  readonly you: { readonly id: string; readonly role: Role };
}

async function readLists() {
  const resolved = await resolveWorkspaceSession();
  if (resolved.status !== "ready") throw new Error("No session answered.");
  const reader = memberOf(resolved.session);
  const [joined, managed] = await Promise.all([
    getWorkspaceMembers(reader.workspaceId),
    listManagedMembers(reader.workspaceId),
  ]);
  if (!joined.ok) return joined;
  if (!managed.ok) return managed;
  const value: Lists = {
    invitations: joined.value.invitations,
    members: managed.value.members,
    reader,
    you: resolved.session.member,
  };
  return { ok: true, value } as const;
}

export function Members(props: { readonly navigate: Navigate }) {
  const { data, reload, status } = useKeptApi(readLists);
  const [busy, setBusy] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [problem, setProblem] = useState("");
  const [question, setQuestion] = useState<Question | undefined>();
  const [said, setSaid] = useState("");
  const [InviteDialog, loadInviteDialog] = useOnDemand(async () =>
    (await import("./invite-dialog.tsx")).InviteDialog
  );
  const [MemberQuestion, loadQuestion] = useOnDemand(async () =>
    (await import("./member-question.tsx")).MemberQuestion
  );
  const running = useRef(false);
  const invitations = useRef<HTMLUListElement>(null);
  const invite = useRef<HTMLButtonElement>(null);
  /** The invitation that had the focus when it was changed. */
  const left = useRef<{ readonly email: string; readonly row: number }>(
    undefined,
  );
  useAddressedControl(data !== undefined);
  // A new link is a new invitation, and one taken back is none: either way
  // the row that had the focus is gone once the list is read again.
  const keepPlace = useEffectEvent(() => {
    const was = left.current;
    if (!data || !was) return;
    left.current = undefined;
    // Another question was opened meanwhile, and has the focus.
    if (question) return;
    const now = data.invitations.findIndex(({ email }) => email === was.email);
    focusRow(invitations.current, now < 0 ? was.row : now, invite.current);
  });
  useEffect(() => keepPlace(), [data]);
  if (!data) {
    return status === "loading"
      ? <Loading />
      : <Failed onRetry={reload}>The members could not be loaded.</Failed>;
  }

  const { members, reader, you } = data;
  const { workspaceId } = reader;
  const ask = (next: Question) => {
    loadQuestion();
    setProblem("");
    setQuestion(next);
  };

  /**
   * Runs one change, unless another one is on its way; answers whether it
   * happened, or may have. `change` answers nothing when it sent nothing,
   * because the list was behind. The menus stay enabled meanwhile, or the
   * focus would be lost.
   */
  const run = async (
    change: () => Promise<Settled<unknown> | undefined>,
    failed: string,
  ): Promise<"done" | "maybe" | "not"> => {
    if (running.current) return "not";
    running.current = true;
    setBusy(true);
    setProblem("");
    const answer = await change();
    running.current = false;
    setBusy(false);
    const done = answer?.status === "ready";
    const lost = answer?.status === "unavailable";
    if (!done) {
      setProblem(
        !answer ? BEHIND : lost ? MAYBE_DONE : answer.problem?.detail ?? failed,
      );
    }
    // What was asked is about a list that may not be so any more.
    if (!answer || lost) setQuestion(undefined);
    if (done || !answer || lost || answer.problem?.status === 404) reload();
    return done ? "done" : lost ? "maybe" : "not";
  };

  const change = async (
    member: ManagedMember,
    next: Partial<Pick<ManagedMember, "role" | "status">>,
  ) => {
    const end = await run(
      async () => {
        // The role and the status are saved together, so a row that is behind
        // would undo what somebody else did to the one that is not meant.
        const now = await settle(() => listManagedMembers(workspaceId));
        const same = now.data?.members.find(({ id }) => id === member.id);
        // Nothing was sent yet, so nothing can have changed.
        if (!now.data) return { ...now, status: "problem" };
        if (same?.role !== member.role || same.status !== member.status) {
          return undefined;
        }
        return await settle(() =>
          updateManagedMember(member.id, {
            role: next.role ?? member.role,
            status: next.status ?? member.status,
          }, workspaceId)
        );
      },
      `Nothing was changed for ${member.name || member.email}. Try again.`,
    );
    if (end === "not") return;
    setQuestion(undefined);
    if (member.id !== you.id) return;
    // What the reader may do here has changed with their own role, or may
    // have: this page opened anew shows which.
    clearSessionCache();
    props.navigate(
      end === "done" && next.role === "member"
        ? "/app/settings"
        : "/app/settings/members",
    );
  };

  const resend = async (invitation: Invitation) => {
    const { email, role } = invitation;
    const row = data.invitations.indexOf(invitation);
    const end = await run(
      () =>
        settle(() => createWorkspaceInvitation({ email, role }, workspaceId)),
      `The link for ${email} was not sent. Try again.`,
    );
    if (end === "not") return;
    left.current = { email, row };
    // The row looks the same as before.
    if (end === "done") toast(`${email} was sent a new link.`);
  };

  const takeBack = async (invitation: Invitation) => {
    const row = data.invitations.indexOf(invitation);
    const end = await run(
      () => settle(() => revokeWorkspaceInvitation(invitation.id, workspaceId)),
      "The invitation still stands. Try again.",
    );
    if (end === "not") return;
    left.current = { email: invitation.email, row };
    setQuestion(undefined);
    if (end === "done") {
      setSaid(`The invitation for ${invitation.email} was taken back.`);
    }
  };

  const actionsFor = (member: ManagedMember): readonly Action[] => {
    const can = memberActions(member, you, members);
    const own = member.id === you.id;
    return [
      ...can.roles.map((role) => ({
        name: `Make ${own ? "yourself" : "them"} ${
          role === "member" ? "a" : "an"
        } ${role}`,
        onSelect: () =>
          own || role === "owner"
            ? ask({ member, role })
            : void change(member, { role }),
      })),
      ...(can.restore
        ? [{
          name: "Let them back in",
          onSelect: () => void change(member, { status: "active" }),
        }]
        : []),
      ...(can.suspend
        ? [{
          line: true,
          name: "Suspend",
          onSelect: () => ask({ member }),
          tone: "danger" as const,
        }]
        : []),
    ];
  };
  const rows = members.map((member) => ({
    actions: actionsFor(member),
    member,
  }));
  // Every role stands in one column, also where a row has no menu beside it.
  const menus = data.invitations.length > 0 ||
    rows.some(({ actions }) => actions.length > 0);

  return (
    <>
      {status === "problem" || status === "unavailable"
        ? (
          <Failed onRetry={reload}>
            The members could not be read again, so this may be out of date.
          </Failed>
        )
        : null}
      <ul aria-label="Members" className="rows">
        {rows.map(({ actions, member }) => {
          const name = member.name || member.email;
          return (
            <li key={member.id}>
              <Avatar initials={nameInitials(name)} />
              <div className="row-main">
                <p className="row-title">
                  {name}
                  {member.id === you.id
                    ? <span className="tag ml-2">You</span>
                    : null}
                  {member.status === "suspended"
                    ? (
                      <span className="tag ml-2">
                        Suspended
                      </span>
                    )
                    : null}
                </p>
                {member.name
                  ? <p className="row-note">{member.email}</p>
                  : null}
              </div>
              <div className="row-end">
                {ROLES[member.role]}
                {actions.length > 0
                  ? <Actions label={`More for ${name}`} of={actions} />
                  : menus
                  ? <span className="w-(--control)" />
                  : null}
              </div>
            </li>
          );
        })}
      </ul>
      {problem && !question
        ? <p className="problem mt-3" role="alert">{problem}</p>
        : null}
      <div className="settings-end">
        <Button
          id="invite"
          onClick={() => {
            loadInviteDialog();
            setInviting(true);
          }}
          ref={invite}
        >
          Invite someone
        </Button>
      </div>
      {data.invitations.length > 0
        ? (
          <section aria-labelledby="invited" className="settings-after">
            <h2 className="mb-2" id="invited">Invited</h2>
            <ul aria-labelledby="invited" className="rows" ref={invitations}>
              {data.invitations.map((invitation) => (
                <li key={invitation.id}>
                  <div className="row-main">
                    <p className="row-title">{invitation.email}</p>
                    <p className="row-note">
                      Invited{" "}
                      <Ago instant={invitation.createdAt} member={reader} />
                      {invitation.invitedBy
                        ? ` by ${invitation.invitedBy.name}`
                        : null}
                      . The link works until {aheadWords(
                        dayOf(invitation.expiresAt, reader.effectiveTimezone),
                        todayOf(reader),
                        reader.locale,
                      )}.
                    </p>
                  </div>
                  <div className="row-end">
                    {ROLES[invitation.role]}
                    <Actions
                      label={`More for ${invitation.email}`}
                      of={[
                        {
                          name: "Send a new link",
                          onSelect: () => void resend(invitation),
                        },
                        {
                          line: true,
                          name: "Take the invitation back",
                          onSelect: () => ask({ invitation }),
                          tone: "danger",
                        },
                      ]}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
        : null}
      <p className="sr-only" role="status">{said}</p>
      {inviting && InviteDialog
        ? (
          <InviteDialog
            onClose={() => setInviting(false)}
            onLost={reload}
            onSent={(email) => {
              setInviting(false);
              setSaid(`${email} was sent a link.`);
              reload();
            }}
            workspaceId={workspaceId}
          />
        )
        : null}
      {MemberQuestion
        ? (
          <MemberQuestion
            busy={busy}
            onCancel={() => {
              setQuestion(undefined);
              setProblem("");
            }}
            onConfirm={(asked) =>
              "invitation" in asked
                ? void takeBack(asked.invitation)
                : void change(
                  asked.member,
                  asked.role ? { role: asked.role } : { status: "suspended" },
                )}
            problem={question ? problem : ""}
            question={question}
          />
        )
        : null}
    </>
  );
}

/** Mounts the members over the lines `members.astro` drew. */
export function mountMembersPage(
  root: ParentNode = document,
  navigate: Navigate = browserNavigate,
): () => void {
  const container = root.querySelector<HTMLElement>("[data-settings-members]");
  if (!container) return () => undefined;
  return mountIsland(
    container,
    MEMBERS_ISLAND,
    <Members navigate={navigate} />,
  );
}
