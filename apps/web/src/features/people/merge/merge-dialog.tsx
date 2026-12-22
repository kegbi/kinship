/**
 * Making two people one: who stays, what moves to them, where the two differ,
 * and that it cannot be undone.
 *
 * It opens from two places. The possible duplicates name both people; a
 * person's menu names that person, and this first asks for the other one. The
 * server says what the merge would do for exactly the choice that is shown,
 * and it is confirmed against that answer: when either person changed in the
 * meantime nothing is merged, and the member sees how things are now.
 *
 * Whoever stays keeps everything of their own and takes the other's only
 * where they have nothing, so the one choice to make is who stays.
 */

import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  listPeople,
  mergePeople,
  type PersonMerged,
  type PersonMergePreview,
  previewPeopleMerge,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHead } from "@/components/ui/dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  settle,
  useApi,
  useLatestRequest,
} from "../../../islands/core/index.ts";
import { searchIcon } from "../../../lib/icons.ts";
import {
  displayPersonName,
  nameInitials,
  type PersonNameOrder,
} from "../../../lib/person-name.ts";
import {
  changedMeanwhile,
  mergeDifference,
  mergeMoves,
  type MergePerson,
  mergeProblem,
} from "./merge-state.ts";

export interface MergeDialogProps {
  /** The person the dialog was opened for, who stays unless told otherwise. */
  readonly anchor: MergePerson;
  /** The other person, when the opener already knows them. */
  readonly other?: MergePerson | undefined;
  /** What tells the two apart when their names are the same. */
  readonly roles: { readonly anchor: string; readonly other: string };
  readonly workspaceId: string;
  readonly nameOrder: PersonNameOrder;
  /** Where focus returns when the dialog closes: the control that opened it. */
  readonly finalFocus: RefObject<HTMLElement | null>;
  readonly onCancel: () => void;
  readonly onMerged: (merged: PersonMerged) => void;
}

const FOUND_LIMIT = 10;
const TYPING_MS = 160;

export function MergeDialog(props: MergeDialogProps) {
  const [other, setOther] = useState(props.other);
  const [merging, setMerging] = useState(false);
  const start = useRef<HTMLInputElement>(null);
  // The dialog places the focus when it opens; this, when its content changes.
  useLayoutEffect(() => start.current?.focus(), [other]);
  return (
    <Dialog
      onOpenChange={() => {
        if (!merging) props.onCancel();
      }}
      open
    >
      <DialogContent finalFocus={props.finalFocus} initialFocus={start}>
        <DialogHead title="Merge two people" />
        {other
          ? (
            <Merge
              {...props}
              merging={merging}
              onChooseAgain={props.other
                ? undefined
                : () => setOther(undefined)}
              other={other}
              setMerging={setMerging}
              start={start}
            />
          )
          : <FindOther {...props} onChoose={setOther} start={start} />}
      </DialogContent>
    </Dialog>
  );
}

function Portrait(
  props: { readonly name: string; readonly person: MergePerson },
) {
  return (
    <Avatar
      avatar={props.person.avatar}
      initials={nameInitials(props.name)}
      size="sm"
    />
  );
}

/**
 * Who the other one is. It starts with everybody who shares the first name,
 * because that is mostly who a second record is about.
 */
function FindOther(
  props:
    & Pick<MergeDialogProps, "anchor" | "nameOrder" | "workspaceId">
    & {
      readonly onChoose: (person: MergePerson) => void;
      readonly start: RefObject<HTMLInputElement | null>;
    },
) {
  const { anchor, nameOrder, start, workspaceId } = props;
  const [words, setWords] = useState(
    anchor.givenName || anchor.familyName || anchor.nickname || "",
  );
  const [found, setFound] = useState<
    readonly MergePerson[] | "failed" | undefined
  >(undefined);
  const request = useLatestRequest();
  const search = async (): Promise<void> => {
    const text = words.trim();
    const answer = await request(() =>
      listPeople({
        excludePersonId: anchor.id,
        limit: FOUND_LIMIT,
        ...(text ? { search: text } : {}),
      }, workspaceId)
    );
    if (answer) setFound(answer.data?.people ?? "failed");
  };
  const typed = useEffectEvent(() => void search());
  const opened = useRef(false);
  useEffect(() => {
    const timer = setTimeout(
      () => typed(),
      opened.current ? TYPING_MS : 0,
    );
    opened.current = true;
    return () => clearTimeout(timer);
  }, [words]);

  return (
    <div className="form">
      <div className="grid gap-1.5">
        <label htmlFor="merge-search">
          Who else is {displayPersonName(anchor, nameOrder)}?
        </label>
        <div className="search-field">
          <Icon path={searchIcon} />
          <input
            autoComplete="off"
            id="merge-search"
            maxLength={200}
            onChange={(event) => setWords(event.target.value)}
            onFocus={(event) => event.target.select()}
            placeholder="Name or nickname"
            ref={start}
            type="search"
            value={words}
          />
        </div>
      </div>
      {found === undefined
        ? <Loading />
        : found === "failed"
        ? (
          <Failed onRetry={() => void search()}>
            People didn’t load.
          </Failed>
        )
        : (
          <>
            <p
              className={found.length > 0 ? "sr-only" : "quiet"}
              role="status"
            >
              {found.length === 0
                ? "Nobody else has that name."
                : found.length === 1
                ? "1 person found."
                : `${found.length} people found.`}
            </p>
            <ul aria-label="People with that name">
              {found.map((person) => {
                const name = displayPersonName(person, nameOrder);
                return (
                  <li key={person.id}>
                    <button
                      className="menu-item"
                      onClick={() => props.onChoose(person)}
                      type="button"
                    >
                      <Portrait name={name} person={person} />
                      {name}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
    </div>
  );
}

/** Both are known: who stays, what that does, and the button that does it. */
function Merge(
  props: MergeDialogProps & {
    readonly merging: boolean;
    readonly onChooseAgain: (() => void) | undefined;
    readonly other: MergePerson;
    readonly setMerging: (merging: boolean) => void;
    readonly start: RefObject<HTMLInputElement | null>;
  },
) {
  const { anchor, merging, other, roles, workspaceId } = props;
  const [staysId, setStaysId] = useState(anchor.id);
  const [problem, setProblem] = useState("");
  const goesId = staysId === anchor.id ? other.id : anchor.id;
  // A new choice is a new question, so an answer is only ever about this one.
  const preview = useApi(
    useMemo(
      () => () => previewPeopleMerge(staysId, goesId, workspaceId),
      [goesId, staysId, workspaceId],
    ),
  );
  const people = [
    { person: anchor, role: roles.anchor },
    { person: other, role: roles.other },
  ].map((entry) => ({
    ...entry,
    name: displayPersonName(entry.person, props.nameOrder),
  }));
  const stays = people.find(({ person }) => person.id === staysId)!;
  const sameName = people[0]!.name === people[1]!.name;

  const merge = async (before: PersonMergePreview): Promise<void> => {
    props.setMerging(true);
    setProblem("");
    const answer = await settle(() =>
      mergePeople(staysId, {
        confirmed: true,
        conflictsDigest: before.conflictsDigest,
        duplicateId: goesId,
        duplicateRevision: before.duplicate.updatedAt,
        primaryRevision: before.primary.updatedAt,
      }, workspaceId)
    );
    if (answer.data) return props.onMerged(answer.data);
    props.setMerging(false);
    setProblem(mergeProblem(answer.problem));
    if (changedMeanwhile(answer.problem)) preview.reload();
  };

  let whatHappens: ReactNode = <Loading />;
  if (preview.data) {
    const { conflicts, moves } = preview.data;
    whatHappens = (
      <>
        <p>
          {mergeMoves(
            moves,
            sameName ? `${stays.name} (${stays.role})` : stays.name,
          )}
        </p>
        {conflicts.length > 0
          ? (
            <div>
              <h3 id="merge-differences">Where they differ</h3>
              <p className="hint mb-1">Whoever stays keeps their own.</p>
              <ul aria-labelledby="merge-differences" className="rows">
                {conflicts.map(mergeDifference).map((difference) => (
                  <li key={difference.fact}>
                    <div className="row-main">
                      <p className="row-title">{difference.fact}</p>
                      {/* Beside each other, or below when they are long. */}
                      <p className="row-note flex flex-wrap gap-x-5">
                        <span>Kept: {difference.kept}</span>{" "}
                        <span>Discarded: {difference.discarded}</span>
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
          : null}
      </>
    );
  } else if (preview.status === "problem" && preview.problem!.status < 500) {
    whatHappens = (
      <p className="problem" role="alert">{mergeProblem(preview.problem)}</p>
    );
  } else if (preview.status !== "loading") {
    whatHappens = (
      <Failed onRetry={preview.reload}>
        What the merge would change didn’t load.
      </Failed>
    );
  }

  return (
    <div aria-busy={merging || undefined} className="form">
      <fieldset disabled={merging}>
        <legend>Who stays?</legend>
        {people.map(({ name, person, role }) => (
          <label className="flex w-full py-1.5" key={person.id}>
            <input
              checked={person.id === staysId}
              name="merge-stays"
              onChange={() => {
                setStaysId(person.id);
                setProblem("");
              }}
              ref={person === anchor ? props.start : undefined}
              type="radio"
              value={person.id}
            />
            <Portrait name={name} person={person} />
            <span className="min-w-0">
              {name} <span className="small quiet block">{role}</span>
            </span>
          </label>
        ))}
        {props.onChooseAgain
          ? (
            <button
              className="add-more"
              onClick={props.onChooseAgain}
              type="button"
            >
              Choose someone else
            </button>
          )
          : null}
      </fieldset>
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div aria-live="polite" className="form">{whatHappens}</div>
      <p className="late">This can’t be undone.</p>
      <div className="dialog-actions">
        <Button disabled={merging} onClick={props.onCancel} variant="ghost">
          Cancel
        </Button>
        <Button
          aria-busy={merging}
          disabled={merging || !preview.data}
          onClick={() => {
            if (preview.data) void merge(preview.data);
          }}
          variant="destructive"
        >
          Merge
        </Button>
      </div>
    </div>
  );
}
