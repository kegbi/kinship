/**
 * People who may be in here twice: one line on the People page, and only when
 * there are some. It opens the pairs, and each is either merged into one or
 * kept as two people, for everybody and for good.
 *
 * It is a suggestion beside the list of people. So it is drawn, and read, only
 * once the browser has nothing better to do, and it says nothing at all when
 * there is nothing to say or when it could not be read. The server sends the
 * first pairs of a long list; once the last of those is answered, it is asked
 * for the next ones.
 */

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  dismissPeopleDuplicate,
  listPeopleDuplicates,
  type PeopleDuplicatePair,
  type PeopleDuplicatePerson,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHead } from "@/components/ui/dialog.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { settle, useLatestRequest } from "../../../islands/core/index.ts";
import { loadMember, type Member } from "../../../lib/member.ts";
import { displayPersonName, nameInitials } from "../../../lib/person-name.ts";
import { MergeDialog } from "../merge/merge-dialog.tsx";

export interface PeopleDuplicatesProps {
  /** Where a merge leads; the browser's own navigation by default. */
  readonly navigate?: (path: string) => void;
}

interface Found {
  readonly member: Member;
  readonly pairs: readonly PeopleDuplicatePair[];
  /** The server holds more than it sent. */
  readonly truncated: boolean;
}

const browserNavigate = (path: string) => globalThis.location.assign(path);

/** A pair's two people; the contract publishes exactly two. */
function both(pair: PeopleDuplicatePair) {
  return pair.people as unknown as readonly [
    PeopleDuplicatePerson,
    PeopleDuplicatePerson,
  ];
}

function pairKey(pair: PeopleDuplicatePair): string {
  return pair.people.map(({ id }) => id).join(":");
}

const COUNTS = ["One person", "Two people", "Three people", "Four people"];

function howMany({ pairs, truncated }: Found): string {
  return truncated
    ? `More than ${pairs.length} people`
    : COUNTS[pairs.length - 1] ?? `${pairs.length} people`;
}

const REASONS = {
  email: "email address",
  name: "name",
  phone: "phone number",
} as const;
const AND = new Intl.ListFormat("en", { type: "conjunction" });

/** What the two have in common, the most telling first. */
function why(reasons: PeopleDuplicatePair["reasons"]): string {
  const same = (["name", "email", "phone"] as const)
    .filter((reason) => reasons.includes(reason))
    .map((reason) => REASONS[reason]);
  return `Same ${AND.format(same)}`;
}

export function PeopleDuplicates(props: PeopleDuplicatesProps) {
  const [found, setFound] = useState<Found | "failed" | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const request = useLatestRequest();

  const ask = async (): Promise<Found | "failed"> => {
    const member = await loadMember();
    const answer = member &&
      await request(() => listPeopleDuplicates(member.workspaceId));
    if (!member || !answer?.data) return "failed";
    const { pairs, truncated } = answer.data;
    return { member, pairs, truncated };
  };
  const read = () => {
    setFound(undefined);
    void ask().then(setFound);
  };
  const first = useEffectEvent(() => void ask().then(setFound));
  useEffect(() => first(), []);

  const answered = (key: string) => {
    if (typeof found !== "object") return;
    const pairs = found.pairs.filter((pair) => pairKey(pair) !== key);
    if (pairs.length === 0 && found.truncated) read();
    else setFound({ ...found, pairs });
  };

  const some = typeof found === "object" && found.pairs.length > 0;
  return (
    <>
      {some
        ? (
          <p className="quiet">
            {howMany(found)} may be in here twice.{" "}
            <button
              className="text-link"
              onClick={() => setOpen(true)}
              ref={opener}
              type="button"
            >
              Take a look
            </button>
          </p>
        )
        : null}
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent
          // While two people are merged, this must not look out from behind.
          className="data-nested-dialog-open:invisible"
          // Once every pair is answered, the line that opened this is gone.
          finalFocus={() =>
            opener.current ?? document.querySelector<HTMLElement>("main")}
        >
          <DialogHead title="The same person twice?" />
          {found === undefined
            ? <Loading />
            : found === "failed"
            ? (
              <Failed onRetry={read}>
                The next ones didn’t load.
              </Failed>
            )
            : (
              <Pairs
                member={found.member}
                navigate={props.navigate ?? browserNavigate}
                onAnswered={answered}
                onDone={() => setOpen(false)}
                pairs={found.pairs}
              />
            )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Pairs(
  props: {
    readonly member: Member;
    readonly navigate: (path: string) => void;
    /** The two are kept apart, and are not suggested again. */
    readonly onAnswered: (key: string) => void;
    readonly onDone: () => void;
    readonly pairs: readonly PeopleDuplicatePair[];
  },
) {
  const { member, pairs } = props;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState({ key: "", words: "" });
  const [merging, setMerging] = useState<PeopleDuplicatePair | undefined>(
    undefined,
  );
  const mergeOpener = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  /** The place of the pair that was just answered. */
  const gone = useRef<number | undefined>(undefined);

  // Its buttons went with the pair, so the next pair takes the focus.
  useLayoutEffect(() => {
    if (gone.current === undefined) return;
    const rows = list.current?.children;
    const next = rows?.[Math.min(gone.current, rows.length - 1)];
    gone.current = undefined;
    (next?.querySelector("button") ?? done.current)?.focus();
  }, [pairs]);

  const keepApart = async (
    pair: PeopleDuplicatePair,
    index: number,
  ): Promise<void> => {
    const key = pairKey(pair);
    const [one, other] = both(pair);
    setSaving(true);
    setProblem({ key: "", words: "" });
    const answer = await settle(() =>
      dismissPeopleDuplicate(
        { personIds: [one.id, other.id] },
        member.workspaceId,
      )
    );
    setSaving(false);
    if (answer.status !== "ready") {
      return setProblem({
        key,
        words: answer.problem?.detail ??
          "That wasn’t saved. Check your connection and try again.",
      });
    }
    gone.current = index;
    props.onAnswered(key);
  };

  if (pairs.length === 0) {
    return (
      <>
        <p role="status">That’s everyone.</p>
        <div className="dialog-actions">
          <Button onClick={props.onDone} ref={done} variant="outline">
            Done
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <ul className="rows" ref={list}>
        {pairs.map((pair, index) => {
          const key = pairKey(pair);
          const people = both(pair).map((person) => ({
            ...person,
            name: displayPersonName(person, member.nameOrder),
          }));
          const names = people.map(({ name }) => name).join(" and ");
          return (
            <li className="flex-wrap" key={key}>
              <span className="flex gap-1">
                {people.map(({ avatar, id, name }) => (
                  <Avatar
                    avatar={avatar}
                    initials={nameInitials(name)}
                    key={id}
                    size="sm"
                  />
                ))}
              </span>
              <div className="min-w-0 flex-1 basis-48">
                <p className="row-title">
                  {people.map(({ id, name }, place) => (
                    <span key={id}>
                      {place === 0 ? "" : " and "}
                      <a href={`/app/people/${id}`}>{name}</a>
                    </span>
                  ))}
                </p>
                <p className="row-note">{why(pair.reasons)}</p>
                {problem.key === key
                  ? (
                    <p className="field-problem" role="alert">
                      {problem.words}
                    </p>
                  )
                  : null}
              </div>
              <div className="row-end">
                <Button
                  aria-label={`Merge ${names}`}
                  disabled={saving}
                  onClick={(event) => {
                    mergeOpener.current = event.currentTarget;
                    setMerging(pair);
                  }}
                  size="small"
                  variant="outline"
                >
                  Merge
                </Button>
                <Button
                  aria-label={`They’re different: ${names}`}
                  disabled={saving}
                  onClick={() => void keepApart(pair, index)}
                  size="small"
                  variant="ghost"
                >
                  They’re different
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {merging
        ? (
          <MergeDialog
            anchor={both(merging)[0]}
            finalFocus={mergeOpener}
            nameOrder={member.nameOrder}
            onCancel={() => setMerging(undefined)}
            onMerged={(merged) => props.navigate(merged.next)}
            other={both(merging)[1]}
            roles={{ anchor: "added first", other: "added later" }}
            workspaceId={member.workspaceId}
          />
        )
        : null}
    </>
  );
}
