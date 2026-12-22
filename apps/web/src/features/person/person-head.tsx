/**
 * Who this is, when you last spoke, and what you can do about it now. The
 * rest of what can be done with a person is one press away in the menu.
 */

import { useRef, useState } from "react";
import {
  archivePerson,
  restorePerson,
  setPersonStar,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Actions } from "@/components/ui/actions.tsx";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { LongText } from "@/components/ui/long-text.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import { settle } from "../../islands/core/index.ts";
import {
  archiveIcon,
  bookIcon,
  calendarIcon,
  callIcon,
  clockIcon,
  fileIcon,
  imageIcon,
  mailIcon,
  noteIcon,
  peopleIcon,
  starIcon,
  trashIcon,
} from "../../lib/icons.ts";
import { displayPersonName, nameInitials } from "../../lib/person-name.ts";
import { rhythmWords, ringOf } from "../../lib/rhythm.ts";
import { agoWords, dayOf, exactTime } from "../../lib/when.ts";
import { showToast } from "../shell/toasts/toasts.ts";
import { dateWords } from "./dates.ts";
import { contactLines, factsOf, latestWorkFirst, workLine } from "./facts.ts";
import { focusIfLost } from "./focus.ts";
import { problemWords, usePerson } from "./person-context.ts";

export function PersonHead() {
  const page = usePerson();
  const { archived, member, name, person, rail, summary, today } = page;
  const rhythm = rail.reminders.status === "ready"
    ? rail.reminders.value.cadences.find(({ isActive }) => isActive)
    : undefined;
  const { nickname } = person;
  const formal = displayPersonName(
    { ...person, nickname: "" },
    member.nameOrder,
  );
  const named = person.givenName || person.familyName;
  const work = rail.work.status === "ready"
    ? latestWorkFirst(factsOf(rail.work.value.records, "work")).find((
      { value },
    ) => value.isCurrent)
    : undefined;
  const about = person.description ??
    (work ? workLine(work, member.locale).text : undefined);
  // What to use first, or the first there is when nobody said.
  const contacts = rail["contact-methods"];
  const ways = contacts.status === "ready"
    ? contactLines(
      factsOf(contacts.value.records, "contact-methods"),
      contacts.value.options,
      summary?.primaryContactMethods,
    )
    : [];
  const call = ways.find(({ href }) => href?.startsWith("tel:"));
  const mail = ways.find(({ href }) => href?.startsWith("mailto:"));
  return (
    <header className="person-head" id="person-head">
      <Avatar
        avatar={person.avatar}
        initials={nameInitials(name)}
        ring={archived || person.isDeceased
          ? undefined
          : ringOf(rhythm, today, member)}
        size="xl"
      />
      <div>
        <div className="person-name">
          <h1 tabIndex={-1}>
            {named ? formal : nickname ?? formal}
            {named && nickname
              ? (
                <>
                  {" "}
                  <span className="person-nickname">“{nickname}”</span>
                </>
              )
              : null}
          </h1>
          {archived ? null : <Star />}
          <Standing />
        </div>
        {about ? <LongText className="person-about">{about}</LongText> : null}
        <LastSpoke rhythm={rhythm} />
      </div>
      <div className="person-actions">
        {archived
          ? null
          : <Button data-add="contact" type="button">Log contact</Button>}
        {call
          ? (
            <a
              aria-label={`Call ${call.text}`}
              className={buttonVariants({ size: "icon", variant: "outline" })}
              href={call.href}
            >
              <Icon path={callIcon} />
            </a>
          )
          : null}
        {mail
          ? (
            <a
              aria-label={`Write to ${mail.text}`}
              className={buttonVariants({ size: "icon", variant: "outline" })}
              href={mail.href}
            >
              <Icon path={mailIcon} />
            </a>
          )
          : null}
        <PersonMenu />
      </div>
    </header>
  );
}

/** What to know before anything else is said about them. */
function Standing() {
  const { member, person, rail } = usePerson();
  const dates = rail["important-dates"];
  const died = dates.status === "ready"
    ? dates.value.dates.find(({ kind }) => kind === "deceased")
    : undefined;
  const words = [
    person.isSelf ? "This is you" : "",
    person.isDeceased
      ? died && died.precision !== "unknown"
        ? `Died ${dateWords(died, member.locale)}`
        : "Has died"
      : "",
    person.isPartial ? "Full name not known" : "",
  ].filter(Boolean);
  return words.map((word) => <span className="tag" key={word}>{word}</span>);
}

function LastSpoke(
  { rhythm }: {
    readonly rhythm: Parameters<typeof rhythmWords>[0] | undefined;
  },
) {
  const { archived, member, open, person, rail, today } = usePerson();
  const last = person.lastContactAt;
  if (person.isDeceased && !last) return null;
  const words = rhythm && !person.isDeceased
    ? rhythmWords(rhythm, today, member)
    : undefined;
  return (
    <p className="person-spoke">
      {last
        ? (
          <>
            Last spoke{" "}
            <b className="mark" title={exactTime(last, member)}>
              {agoWords(dayOf(last, member.effectiveTimezone), today)}
            </b>
          </>
        )
        : <span className="quiet">Nothing written down yet</span>}{" "}
      {archived || person.isDeceased || rail.reminders.status !== "ready"
        ? null
        : (
          <span className="quiet">
            <span className="person-dot">·</span>{" "}
            <button
              aria-haspopup="dialog"
              className="person-rhythm"
              onClick={() => open({ is: "rhythm" })}
              type="button"
            >
              {words
                ? (
                  <>
                    {words.every},{" "}
                    <span className={words.late ? "late" : undefined}>
                      {words.next}
                    </span>
                  </>
                )
                : "Set how often to be in touch"}
            </button>
          </span>
        )}
    </p>
  );
}

function Star() {
  const { member, person, personId, refresh } = usePerson();
  const [moving, setMoving] = useState<boolean | undefined>();
  const starred = moving ?? person.isStarred;
  const toggle = async () => {
    if (moving !== undefined) return;
    setMoving(!starred);
    const answer = await settle(() =>
      setPersonStar(personId, !starred, member.workspaceId)
    );
    if (answer.data) await refresh();
    else {
      showToast({ message: problemWords(answer.problem), tone: "error" });
    }
    setMoving(undefined);
  };
  return (
    <button
      aria-label="Star"
      aria-pressed={starred}
      className="person-star"
      onClick={() => void toggle()}
      title={starred
        ? "Starred for everyone in this workspace"
        : "Star for everyone in this workspace"}
      type="button"
    >
      <Icon className={starred ? "icon-filled" : ""} path={starIcon} />
    </button>
  );
}

/**
 * Puts the person away, or brings them back. Being back shows by itself;
 * being away says how to undo it.
 */
export function useArchive(): (archive: boolean) => Promise<void> {
  const { member, person, personId, refresh, say } = usePerson();
  const moving = useRef(false);
  const move = async (archive: boolean, revision: string): Promise<void> => {
    if (moving.current) return;
    moving.current = true;
    const input = { expectedUpdatedAt: revision };
    const answer = await settle<{
      readonly person: { readonly updatedAt: string };
    }>(() =>
      archive
        ? archivePerson(personId, input, member.workspaceId)
        : restorePerson(personId, input, member.workspaceId)
    );
    if (answer.data || answer.problem?.code?.endsWith("_stale")) {
      await refresh();
    }
    moving.current = false;
    if (!answer.data) {
      return showToast({
        message: problemWords(answer.problem),
        tone: "error",
      });
    }
    if (!archive) {
      say("They are back.");
      // Undo went with its message.
      return focusIfLost("head");
    }
    const { updatedAt } = answer.data.person;
    showToast({
      action: { label: "Undo", onSelect: () => void move(false, updatedAt) },
      message: "Archived. They are on the list of archived people now.",
      tone: "success",
    });
  };
  return (archive) => move(archive, person.updatedAt);
}

function PersonMenu() {
  const { archived, member, open, person, personId, rail } = usePerson();
  const archive = useArchive();
  const page = `/app/people/${personId}`;
  return (
    <Actions
      className={buttonVariants({ size: "icon", variant: "outline" })}
      id="person-more"
      label="More"
      of={[
        !archived && {
          icon: noteIcon,
          name: "Edit name and details",
          onSelect: () => open({ is: "edit" }),
        },
        !archived && {
          icon: imageIcon,
          name: "Change picture",
          onSelect: () => open({ is: "picture" }),
        },
        !archived && !person.isDeceased &&
        rail.reminders.status === "ready" && {
          icon: clockIcon,
          name: "How often to be in touch",
          onSelect: () => open({ is: "rhythm" }),
        },
        !archived && {
          icon: peopleIcon,
          name: "Merge with another person…",
          onSelect: () => open({ is: "merge" }),
        },
        {
          href: `${page}/activity-report`,
          icon: calendarIcon,
          line: true,
          name: "Report by year",
        },
        member.role !== "member" && {
          href: `${page}/audit`,
          icon: bookIcon,
          name: "History of changes",
        },
        {
          href:
            `/api/v1/people/${personId}/vcard?workspaceId=${member.workspaceId}`,
          icon: fileIcon,
          name: "Download as a vCard",
        },
        {
          icon: archiveIcon,
          line: true,
          name: archived ? "Restore" : "Archive",
          onSelect: () => void archive(!archived),
        },
        {
          icon: trashIcon,
          name: "Delete…",
          onSelect: () => open({ is: "delete" }),
          tone: "danger",
        },
      ]}
    />
  );
}
