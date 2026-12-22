/**
 * One person: who they are, what is known, what is coming up, and everything
 * that happened. One read answers the page, so it appears at once, and after
 * any change the same read says how things stand now.
 */

import {
  type ComponentType,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  getPerson,
  type Interaction,
  type PersonReady,
  recordPersonView,
  type Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Failed } from "@/components/ui/states.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import {
  settle,
  toast,
  useLatestRequest,
  useWindowEvents,
} from "../../islands/core/index.ts";
import { whenIdle } from "../../lib/idle.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import { displayPersonName } from "../../lib/person-name.ts";
import {
  CONTACT_CHANGED_EVENT,
  REMINDER_CHANGED_EVENT,
  TASK_CHANGED_EVENT,
} from "../add/events.ts";
import { personData } from "../add/openers.ts";
import { ComingUp } from "./coming-up.tsx";
import { FactsRail } from "./facts-rail.tsx";
import { FilesList } from "./files-list.tsx";
import {
  focusAfterDialog,
  focusIfLost,
  headingOf,
  openerNow,
  useHandOver,
} from "./focus.ts";
import { HistoryList } from "./history-list.tsx";
import { MoneyList } from "./money-list.tsx";
import {
  PersonContext,
  type PersonDialog,
  type PersonPageData,
  usePerson,
} from "./person-context.ts";
import { PersonHead, useArchive } from "./person-head.tsx";
import { PersonSkeleton } from "./person-skeleton.tsx";
import {
  type PersonBlock,
  personSection,
  type PersonSectionEntry,
} from "./sections.ts";
import { type History, useHistory } from "./use-history.ts";
import { type Things, useThings } from "./use-things.ts";
import { wholeRail } from "./whole-rail.ts";

type State =
  | { readonly answer: PersonReady; readonly is: "ready" }
  | { readonly is: "failed" | "forbidden" | "loading" | "missing" };

export interface PersonPageProps {
  readonly member: Member;
  /** Whom the address names, when it names somebody. */
  readonly personId: string | undefined;
  /** What `?section=` named. */
  readonly section?: string | undefined;
}

export function PersonPage({ member, personId, section }: PersonPageProps) {
  return personId
    ? <Reading member={member} personId={personId} section={section} />
    : <NoPerson is="missing" onRetry={() => undefined} />;
}

function Reading(
  { member, personId, section }: PersonPageProps & {
    readonly personId: string;
  },
) {
  const { workspaceId } = member;
  const asked = personSection(section);
  const [state, setState] = useState<State>({ is: "loading" });
  const request = useLatestRequest();
  const isHere = useRef(false);
  /** What there is to show now; nothing when somebody asked again since. */
  const look = useCallback(async (): Promise<State | undefined> => {
    const answer = await request(async () => {
      const read = await getPerson(personId, workspaceId, "rail");
      if (!read.ok || !read.value.rail) return read;
      const rail = await wholeRail(read.value.rail, personId, member);
      return { ok: true, value: { ...read.value, rail } };
    });
    if (!answer) return undefined;
    if (answer.data) return { answer: answer.data, is: "ready" };
    const refused = answer.problem?.status;
    return {
      is: refused === 404
        ? "missing"
        : refused === 403
        ? "forbidden"
        : "failed",
    };
  }, [member, personId, request, workspaceId]);
  const show = useCallback((next: State | undefined): boolean => {
    if (!next) return true;
    if (next.is !== "ready" && isHere.current) {
      // What is on the page stays there when only a second look failed.
      toast(
        "Kinship didn’t answer, so this page may be out of date. Reload it to be sure.",
        "error",
      );
      return false;
    }
    isHere.current = next.is === "ready";
    setState(next);
    return isHere.current;
  }, []);
  const refresh = useCallback(() => look().then(show), [look, show]);
  useEffect(() => {
    void look().then(show);
  }, [look, show]);

  const history = useHistory(personId, workspaceId, asked?.filter ?? "all");
  const counts = state.is === "ready"
    ? state.answer.summary?.recordCounts
    : undefined;
  const things = useThings(personId, workspaceId, {
    files: (counts?.files ?? 0) > 0,
    money: (counts?.gifts ?? 0) + (counts?.debts ?? 0) > 0,
  });

  const isAgain = useRef(false);
  const again = () => {
    isAgain.current = true;
    setState({ is: "loading" });
    void refresh();
    void history.refresh();
  };
  useEffect(() => {
    if (state.is === "loading" || !isAgain.current) return;
    isAgain.current = false;
    focusIfLost("head");
  }, [state.is]);

  if (state.is === "loading") return <PersonSkeleton />;
  if (state.is !== "ready" || !state.answer.rail) {
    return <NoPerson is={state.is} onRetry={again} />;
  }
  return (
    <Ready
      answer={state.answer}
      asked={asked}
      history={history}
      member={member}
      refresh={refresh}
      things={things}
    />
  );
}

const NO_PERSON = {
  failed: {
    heading: "This person didn’t load",
    words: "Kinship didn’t answer, or the connection dropped.",
  },
  forbidden: {
    heading: "You can’t open this person",
    words: "An owner or admin of this workspace can.",
  },
  missing: {
    heading: "Nobody here",
    words: "They may have been deleted, or merged into somebody else.",
  },
};

function NoPerson(
  { is, onRetry }: {
    readonly is: State["is"];
    readonly onRetry: () => void;
  },
) {
  const { heading, words } =
    NO_PERSON[is === "forbidden" || is === "missing" ? is : "failed"];
  return (
    <div className="person-none" id="person-head">
      <h1 tabIndex={-1}>{heading}</h1>
      {is === "forbidden" || is === "missing"
        ? <p className="quiet">{words}</p>
        : <Failed onRetry={onRetry}>{words}</Failed>}
      <p>
        <a
          className={buttonVariants({ variant: "outline" })}
          href="/app/people"
        >
          All people
        </a>
      </p>
    </div>
  );
}

const loadDialogs = () => import("./dialogs/person-dialogs.tsx");
/** All that opens on this page. */
const loadOpenings = () =>
  Promise.all([
    loadDialogs(),
    import("./composer.tsx"),
    import("@/components/ui/action-menu.tsx"),
  ]);

interface ReadyProps {
  readonly answer: PersonReady;
  readonly asked: PersonSectionEntry | undefined;
  readonly history: History;
  readonly member: Member;
  readonly refresh: () => Promise<boolean>;
  readonly things: Things;
}

function Ready(props: ReadyProps) {
  const { answer, asked, history, member, refresh, things } = props;
  const { person, summary } = answer;
  const rail = answer.rail!;
  const archived = answer.status === "archived";
  const name = displayPersonName(person, member.nameOrder);
  const firstName = person.givenName || person.nickname || name;
  const [dialog, setDialog] = useState<PersonDialog | undefined>();
  const [Dialogs, setDialogs] = useState<
    ComponentType<{ readonly dialog: PersonDialog }> | undefined
  >();
  const [said, setSaid] = useState({ times: 0, words: "" });
  // The same words are said again only when they are drawn again.
  const say = (words: string) =>
    setSaid(({ times }) => ({ times: times + 1, words }));

  const opener = useRef<Element | null>(null);
  const open = (next: PersonDialog) => {
    if (!dialog) opener.current = openerNow();
    setDialog(next);
    if (Dialogs) return;
    loadDialogs().then(
      (module) => setDialogs(() => module.PersonDialogs),
      () => {
        setDialog(undefined);
        toast("That didn’t open. Reload the page and try again.", "error");
      },
    );
  };
  const left = useRef<{ readonly block?: PersonBlock | undefined }>(undefined);
  const close = (block?: PersonBlock) => {
    left.current = { block };
    setDialog(undefined);
  };
  useEffect(() => {
    const closed = left.current;
    if (dialog || !closed) return;
    left.current = undefined;
    const timer = setTimeout(() =>
      focusAfterDialog(opener.current, closed.block)
    );
    return () => clearTimeout(timer);
  }, [dialog]);

  // They come once the page is quiet, so that the first press opens one at
  // once and what is typed right after it has somewhere to go.
  useEffect(
    () => whenIdle(() => void loadOpenings().catch(() => undefined)),
    [],
  );

  useEffect(() => {
    document.title = `${name} — Kinship`;
  }, [name]);
  // Somebody archived is not among those looked at lately.
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (archived) return;
    whenIdle(() =>
      void settle(() => recordPersonView(person.id, member.workspaceId))
        .then(() => setSeen(true))
    );
  }, [archived, member.workspaceId, person.id]);

  useWindowEvents([
    CONTACT_CHANGED_EVENT,
    REMINDER_CHANGED_EVENT,
    TASK_CHANGED_EVENT,
  ], (event) => {
    const detail: unknown = (event as CustomEvent).detail;
    if (!isAbout(event.type, detail, person.id)) return;
    void refresh();
    if (event.type === CONTACT_CHANGED_EVENT) {
      void history.refresh();
      // What the history leaves out now is not seen here.
      const { kind } = detail as Interaction;
      if (history.filter !== "all" && history.filter !== kind) return;
    }
    event.preventDefault();
    if (detail) say("Saved.");
  });

  const counts = summary?.recordCounts;
  const hasMoney = counts !== undefined && counts.gifts + counts.debts > 0;
  const hasFiles = counts !== undefined && counts.files > 0;
  const isWhole = history.is !== "loading" &&
    (!hasMoney || things.money !== undefined) &&
    (!hasFiles || things.files !== undefined);
  useGoTo(asked, isWhole);

  const page: PersonPageData = {
    archived,
    close,
    firstName,
    genderOptions: answer.genderOptions ?? [],
    history,
    member,
    name,
    open,
    person,
    personId: person.id,
    rail,
    refresh,
    say,
    summary,
    things,
    today: todayOf(member),
  };
  const block = asked?.block;
  return (
    <PersonContext value={page}>
      <div
        className="person"
        data-person-ready=""
        data-settled={isWhole && (archived || seen) || undefined}
        {...(archived ? {} : {
          "data-page-person": "",
          ...personData({
            id: person.id,
            name,
            ...(person.avatar ? { avatar: person.avatar } : {}),
          }),
        })}
        {...(person.avatar
          ? { style: { "--person": person.avatar.color } as object }
          : {})}
      >
        {archived ? <Archived /> : null}
        <TurnedOff section={asked} />
        <PersonHead />
        <div className="person-columns">
          <FactsRail asked={block === "audit" ? undefined : block} />
          <div>
            <ComingUp />
            <HistoryList history={history} />
            {hasMoney || block === "money"
              ? (
                <MoneyList
                  money={things.money ??
                    (hasMoney
                      ? undefined
                      : { debts: [], gifts: [], recurringDebts: [] })}
                  onRetry={() => void things.refresh()}
                />
              )
              : null}
            {hasFiles || block === "files"
              ? (
                <FilesList
                  files={things.files ?? (hasFiles ? undefined : [])}
                  onRetry={() => void things.refresh()}
                />
              )
              : null}
          </div>
        </div>
        <p className="sr-only" role="status">
          <span key={said.times}>{said.words}</span>
        </p>
        {dialog && Dialogs ? <Dialogs dialog={dialog} /> : null}
      </div>
    </PersonContext>
  );
}

/** Whether something that was just added or changed is shown on this page. */
function isAbout(name: string, detail: unknown, personId: string): boolean {
  if (!detail || typeof detail !== "object") return name === TASK_CHANGED_EVENT;
  if (name === REMINDER_CHANGED_EVENT) {
    return (detail as { personId?: string }).personId === personId;
  }
  if (name === TASK_CHANGED_EVENT) {
    return (detail as Task).person?.id === personId;
  }
  const record = detail as Interaction;
  const people = [
    ...("person" in record && record.person ? [record.person] : []),
    ...("participants" in record ? record.participants ?? [] : []),
  ];
  return people.some(({ id }) => id === personId);
}

/** Brings the block a link asked for into view, once nothing moves any more. */
function useGoTo(
  asked: PersonSectionEntry | undefined,
  isWhole: boolean,
): void {
  const { block } = asked ?? {};
  const gone = useRef(false);
  useEffect(() => {
    if (block !== "audit") return;
    // The history of changes has a page of its own.
    const page = globalThis.location.pathname.replace(/\/$/u, "");
    globalThis.location.replace(`${page}/audit`);
  }, [block]);
  useEffect(() => {
    if (!block || block === "audit" || gone.current || !isWhole) return;
    gone.current = true;
    // Whoever began to do something meanwhile is left where they are.
    const { activeElement, body } = document;
    if (activeElement && activeElement !== body) return;
    // Somebody archived has no "Coming up" when nothing is planned.
    const heading = headingOf(block) ?? headingOf("head");
    heading?.focus({ preventScroll: true });
    if (block !== "head") heading?.scrollIntoView({ block: "start" });
  }, [block, isWhole]);
}

function Archived() {
  const { firstName } = usePerson();
  const archive = useArchive();
  const notice = useHandOver<HTMLDivElement>("head");
  return (
    <div className="person-notice" ref={notice} role="note">
      <p>
        {firstName}{" "}
        is archived. Everything is kept, and nothing can be changed until they
        are back.
      </p>
      <Button
        onClick={() => void archive(false)}
        size="small"
        variant="outline"
      >
        Restore
      </Button>
    </div>
  );
}

/** A link led to something this workspace does not use. */
function TurnedOff(
  { section }: { readonly section: PersonSectionEntry | undefined },
) {
  const { member, person } = usePerson();
  if (
    !section?.visibilityKey ||
    !person.profileSections?.some(({ id, status }) =>
      id === section.visibilityKey && status === "hidden"
    )
  ) return null;
  return (
    <div className="person-notice" role="note">
      <p>“{section.title}” is turned off in this workspace.</p>
      {member.role === "member" ? null : (
        <a
          className={buttonVariants({ size: "small", variant: "outline" })}
          href="/app/settings/personalization?section=profile-modules"
        >
          Turn it on
        </a>
      )}
    </div>
  );
}
