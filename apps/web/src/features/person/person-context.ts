/**
 * What every part of the person page shares: the person as the last read
 * answered them, who is reading, which dialog is open, and how a change is
 * saved. There is one read for the whole page, so after any change the page
 * asks for it once more instead of patching its parts one by one.
 */

import { createContext, useContext, useRef, useState } from "react";
import type {
  ApiResult,
  Debt,
  Gift,
  ImportantDate,
  PersonFile,
  PersonProfileIdentity,
  PersonRail,
  PersonReady,
  PersonTimelineItem,
  ProblemDetails,
  ProfileFactSectionId,
  RecurringDebt,
  Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { settle, UNSURE } from "../../islands/core/index.ts";
import type { Member } from "../../lib/member.ts";
import type { PersonBlock } from "./sections.ts";
import type { History } from "./use-history.ts";
import type { Things } from "./use-things.ts";

/** What is being added or changed; without a record it is a new one. */
export type PersonDialog =
  | { readonly is: "archive-gift"; readonly gift: Gift }
  | { readonly is: "cancel-debt"; readonly debt: Debt }
  | {
    readonly is: "date";
    readonly date?: ImportantDate;
    /** What a new one is of; a birthday unless there is one. */
    readonly kind?: ImportantDate["kind"];
  }
  | { readonly is: "debt"; readonly debt?: Debt }
  | { readonly is: "delete" }
  | { readonly is: "edit" }
  | { readonly is: "entry"; readonly item: PersonTimelineItem }
  | {
    readonly is: "fact";
    readonly id?: string;
    readonly section: ProfileFactSectionId;
  }
  | { readonly is: "file" }
  | { readonly is: "gift"; readonly gift?: Gift }
  | { readonly is: "life-event" }
  | { readonly is: "merge" }
  | { readonly is: "picture" }
  | { readonly is: "relationship"; readonly id?: string }
  | { readonly is: "reminder"; readonly id: string }
  | { readonly is: "remove-entry"; readonly item: PersonTimelineItem }
  | { readonly is: "remove-file"; readonly file: PersonFile }
  | { readonly is: "rhythm" }
  | { readonly is: "rule"; readonly rule?: RecurringDebt }
  | { readonly is: "settle"; readonly debt: Debt }
  | { readonly is: "task"; readonly task: Task };

export interface PersonPageData {
  readonly archived: boolean;
  /** Closes the dialog; `block` takes the focus when what opened it is gone. */
  readonly close: (block?: PersonBlock) => void;
  /** What they are called in a sentence. */
  readonly firstName: string;
  readonly genderOptions: NonNullable<PersonReady["genderOptions"]>;
  /** What happened, as far as it was opened. */
  readonly history: History;
  readonly member: Member;
  readonly name: string;
  readonly open: (dialog: PersonDialog) => void;
  readonly person: PersonProfileIdentity;
  readonly personId: string;
  readonly rail: PersonRail;
  /** Reads the person again; false when that did not work. */
  readonly refresh: () => Promise<boolean>;
  /** Tells a screen reader what the page itself only shows. */
  readonly say: (words: string) => void;
  readonly summary: PersonReady["summary"];
  /** The gifts, the money, and the files. */
  readonly things: Things;
  /** The member's own day. */
  readonly today: string;
}

export const PersonContext = createContext<PersonPageData | undefined>(
  undefined,
);

export function usePerson(): PersonPageData {
  const page = useContext(PersonContext);
  if (!page) throw new Error("usePerson needs the person page around it");
  return page;
}

/** Whether a module of the workspace shows `section` of a person's page. */
export function sectionIsOn(
  person: PersonProfileIdentity,
  section: string,
): boolean {
  return !person.profileSections?.some(({ id, status }) =>
    id === section && status === "hidden"
  );
}

const STALE =
  "This was changed somewhere else meanwhile. Press again to go ahead with yours.";
/** The answer never came, and a second try could save it a second time. */
const MAYBE_SAVED =
  "The connection dropped before the answer came, so it may be saved already. Close this and look before you try again.";

/** What was wrong with a save: the fields' own reasons before the general one. */
export function problemWords(problem: ProblemDetails | undefined): string {
  if (!problem) return UNSURE;
  if (problem.code?.endsWith("_stale")) return STALE;
  const reasons = Object.values(problem.errors ?? {});
  return reasons.length > 0 ? reasons.join(" ") : problem.detail;
}

export interface Write {
  readonly busy: boolean;
  readonly problem: string;
  /** Says what is missing before anything is sent. */
  readonly refuse: (problem: string) => void;
  /**
   * Sends a change, reads the page again, and answers what was saved. The
   * request id of something new stays the same until an answer came, so the
   * server can tell a second try from a second record.
   */
  readonly write: <T>(
    call: (requestId: string) => Promise<ApiResult<T>>,
    options?: WriteOptions,
  ) => Promise<T | undefined>;
}

export interface WriteOptions {
  /** What else of the page shows it. */
  readonly also?: "history" | "things";
  /** Better words for a refusal the dialog knows how to answer. */
  readonly explain?: (problem: ProblemDetails) => string | undefined;
  /** The person is gone with it, so there is nothing to read again. */
  readonly last?: boolean;
  /** Something new that the server cannot tell from the same thing sent twice. */
  readonly unkeyed?: boolean;
}

export function useWrite(): Write {
  const page = usePerson();
  const [state, setState] = useState({ busy: false, problem: "" });
  const requestId = useRef<string>(undefined);
  const wasLost = useRef(false);
  return {
    ...state,
    refuse: (problem) => setState({ busy: false, problem }),
    write: async (call, { also, explain, last, unkeyed } = {}) => {
      setState({ busy: true, problem: "" });
      const id = requestId.current ??= crypto.randomUUID();
      const { data, problem, status } = await settle(() => call(id));
      const lost = status === "unavailable";
      if (!lost) requestId.current = undefined;
      const stale = problem?.code?.endsWith("_stale") ?? false;
      // The first try was saved after all, and this one says something else.
      const twice = problem?.code?.endsWith("_request_conflict") ?? false;
      if (data && !last || stale || twice || lost && unkeyed) {
        await Promise.all([
          page.refresh(),
          also ? page[also].refresh() : undefined,
        ]);
      }
      // What is newer after a lost answer may well be the first try itself.
      const maybeSaved = twice || lost && unkeyed || stale && wasLost.current;
      wasLost.current = lost;
      setState({
        busy: false,
        problem: data ? "" : (problem && explain?.(problem)) ??
          (maybeSaved ? MAYBE_SAVED : problemWords(problem)),
      });
      return data;
    },
  };
}
