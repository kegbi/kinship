/**
 * Doing one thing for several people: the line that stands in the place of
 * the filters while people are being chosen, and what each act answers.
 *
 * Whoever an act could not reach stays chosen and is named with the reason.
 * Archiving can be taken back from the message that says it happened, so it
 * asks nothing first; deleting cannot, so it does. While an act runs, who is
 * chosen stays as it is.
 */

import { type ReactElement, useEffect, useRef, useState } from "react";
import {
  bulkPeople,
  exportPeopleVCards,
  type PeopleBulkInput,
  type PeopleDirectoryLifecycle,
  type PeopleDirectoryPerson,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { FindMenu } from "@/components/ui/find-menu.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import { MAYBE_DONE, settle } from "../../../islands/core/index.ts";
import { chevronDownIcon } from "../../../lib/icons.ts";
import type { Member } from "../../../lib/member.ts";
import { showToast } from "../../shell/toasts/toasts.ts";
import { DeletePeople } from "./delete-people.tsx";
import type { Deletion } from "./delete-selection.ts";
import {
  choose,
  countWords,
  leave,
  type NotChanged,
  notChanged,
  PEOPLE_CHANGED_EVENT,
  type Selection,
  SELECTION_LIMIT,
} from "./people-list.ts";
import { findCarriedTags, findTags, type TagChoice } from "./tags.ts";

const changed = () => globalThis.dispatchEvent(new Event(PEOPLE_CHANGED_EVENT));

type Change = PeopleBulkInput["action"];
export type Act = Change | "save";

export interface PeopleChoosingProps {
  readonly lifecycle: PeopleDirectoryLifecycle;
  readonly member: Member;
  readonly onDone: () => void;
  readonly onRunning: (act: Act | undefined) => void;
  readonly onSelection: (selection: Selection) => void;
  /** Everybody who can be chosen: those that are shown. */
  readonly people: readonly PeopleDirectoryPerson[];
  /** The act that is on its way. */
  readonly running: Act | undefined;
  readonly selection: Selection;
}

const DONE: Readonly<Record<Change | "delete", (count: number) => string>> = {
  archive: (count) => `Archived ${countWords(count)}.`,
  delete: (count) => `Deleted ${countWords(count)}.`,
  restore: (count) =>
    count === 1 ? "They are back." : `${countWords(count)} are back.`,
  tag: (count) => `Tagged ${countWords(count)}.`,
  untag: (count) => `Took the tag off ${countWords(count)}.`,
};

const list = new Intl.ListFormat("en");

/** What the last act left to say. */
interface Told {
  readonly problem?: string;
  readonly stayed?: readonly NotChanged[];
  /** The names of whoever may be gone or not. */
  readonly unsure?: readonly string[];
}

function save(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // The download reads the address after this task, so it lives a while.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function PeopleChoosing(props: PeopleChoosingProps) {
  const { lifecycle, member, onRunning, people, running, selection } = props;
  const { workspaceId } = member;
  const [{ problem, stayed = [], unsure = [] }, tell] = useState<Told>({});
  const [deleting, setDeleting] = useState(false);
  const all = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => all.current?.focus(), []);

  const shownAndChosen = people.filter(({ id }) => selection.has(id)).length;
  const everybody = people.length > 0 && shownAndChosen === people.length;
  useEffect(() => {
    if (all.current) {
      all.current.indeterminate = selection.size > 0 && !everybody;
    }
  }, [everybody, selection.size]);

  /** Says what happened, and lets go of whoever it reached. */
  const settled = (
    act: Change | "delete",
    { results, unsure = [] }: Pick<Deletion, "results"> & Partial<Deletion>,
  ) => {
    const idsOf = (...outcomes: readonly string[]) =>
      results.filter(({ outcome }) => outcomes.includes(outcome))
        .map(({ personId }) => personId);
    const reached = idsOf("done", "unchanged");
    // Whoever somebody else had archived before is not this member's to undo.
    const done = idsOf("done");
    const left = notChanged(results, selection);
    tell({
      stayed: left,
      unsure: unsure.map((id) => selection.get(id) ?? "Someone"),
    });
    // Whoever stayed was changed by somebody else, or is gone.
    changed();
    if (reached.length > 0) {
      showToast({
        ...(act === "archive" && done.length > 0
          ? { action: { label: "Undo", onSelect: () => void takeBack(done) } }
          : {}),
        message: DONE[act](reached.length),
        tone: "success",
      });
    }
    if (act === "tag" || act === "untag") return;
    if (left.length === 0 && unsure.length === 0) return props.onDone();
    props.onSelection(
      leave(selection, [...reached, ...unsure].map((id) => ({ id }))),
    );
  };

  const takeBack = async (personIds: string[]): Promise<void> => {
    const answer = await settle(() =>
      bulkPeople({ action: "restore", personIds }, workspaceId)
    );
    if (answer.data?.summary.failed !== 0) {
      showToast({
        message: "Somebody may still be archived. Look under Archived people.",
        tone: "error",
      });
    }
    changed();
  };

  const run = async (action: Change, tag?: TagChoice): Promise<void> => {
    if (running) return;
    onRunning(action);
    tell({});
    const answer = await settle(() =>
      bulkPeople({
        action,
        personIds: [...selection.keys()],
        ...(tag ? { tagId: tag.id } : {}),
      }, workspaceId)
    );
    onRunning(undefined);
    if (answer.data) return settled(action, answer.data);
    tell({ problem: answer.problem?.detail ?? MAYBE_DONE });
    if (!answer.problem) changed();
  };

  const download = async (): Promise<void> => {
    if (running) return;
    onRunning("save");
    tell({});
    const answer = await settle(() =>
      exportPeopleVCards({ personIds: [...selection.keys()] }, workspaceId)
    );
    onRunning(undefined);
    if (!answer.data) {
      return tell({
        problem: answer.problem?.detail ?? "The file wasn’t made. Try again.",
      });
    }
    const { blob, filename, skipped } = answer.data;
    save(blob, filename);
    if (skipped > 0) {
      showToast({
        message: `${countWords(skipped)} ${
          skipped === 1 ? "isn’t" : "aren’t"
        } in the file, because they aren’t here any more.`,
        tone: "warning",
      });
    }
  };

  const nobody = selection.size === 0;
  // One act at a time. The button of the one that runs keeps the focus.
  const waits = (act?: Act) =>
    nobody || (running !== undefined && running !== act);
  const tagMenu = (
    words: string,
    act: "tag" | "untag",
    find: ReturnType<typeof findTags>,
  ): ReactElement => (
    <FindMenu<TagChoice>
      disabled={waits(act)}
      empty={act === "tag"
        ? "There are no tags yet. You can add one on a person’s page."
        : "Nobody has a tag yet."}
      find={find}
      findLabel="Find a tag"
      label={words}
      none="No tag by that name."
      onChange={(tag) => tag && void run(act, tag)}
      trigger={
        <button
          aria-label={words}
          className={buttonVariants({ size: "small", variant: "outline" })}
          type="button"
        >
          {words}
          <Icon path={chevronDownIcon} />
        </button>
      }
    />
  );

  return (
    <>
      <div
        aria-busy={running ? true : undefined}
        aria-label="Chosen people"
        className="people-choosing"
        role="group"
      >
        <input
          aria-label="Choose everybody shown"
          checked={everybody}
          disabled={running !== undefined}
          onChange={(event) =>
            props.onSelection(
              event.target.checked
                ? choose(selection, people, member.nameOrder).selection
                : new Map(),
            )}
          ref={all}
          type="checkbox"
        />
        <p role="status">
          {nobody ? "Choose people" : `${selection.size} chosen`}
        </p>
        <Button
          className="people-done"
          disabled={running !== undefined}
          focusableWhenDisabled
          onClick={props.onDone}
          size="small"
          variant="ghost"
        >
          Done
        </Button>
        <div className="people-acts">
          {lifecycle === "active"
            ? (
              <>
                {tagMenu("Add tag", "tag", findTags(workspaceId))}
                {tagMenu(
                  "Remove tag",
                  "untag",
                  findCarriedTags(lifecycle, workspaceId),
                )}
              </>
            )
            : null}
          <Button
            disabled={waits()}
            focusableWhenDisabled
            onClick={() =>
              void run(lifecycle === "active" ? "archive" : "restore")}
            size="small"
            variant="outline"
          >
            {lifecycle === "active" ? "Archive" : "Restore"}
          </Button>
          <Menu
            disabled={waits("save")}
            label="More"
            trigger={
              <button
                className={buttonVariants({
                  size: "small",
                  variant: "outline",
                })}
                ref={more}
                type="button"
              >
                More
                <Icon path={chevronDownIcon} />
              </button>
            }
          >
            <MenuItem disabled={!!running} onSelect={() => void download()}>
              Save as contact cards
            </MenuItem>
            <MenuLine />
            <MenuItem
              disabled={!!running}
              onSelect={() => setDeleting(true)}
              tone="danger"
            >
              Delete
            </MenuItem>
          </Menu>
        </div>
      </div>
      {selection.size >= SELECTION_LIMIT
        ? (
          <p className="small quiet people-stayed" role="status">
            {SELECTION_LIMIT} is as many as can be changed at once.
          </p>
        )
        : null}
      {problem
        ? <p className="problem people-stayed" role="alert">{problem}</p>
        : null}
      {stayed.length > 0
        ? (
          <div className="problem people-stayed" role="alert">
            <p>{countWords(stayed.length)} stayed as they were:</p>
            <ul>
              {stayed.map(({ id, name, reason }) => (
                <li key={id}>
                  {name}: {reason}
                </li>
              ))}
            </ul>
          </div>
        )
        : null}
      {unsure.length > 0
        ? (
          <p className="problem people-stayed" role="alert">
            The connection dropped while {list.format(unsure)}{" "}
            {unsure.length === 1 ? "was" : "were"}{" "}
            being deleted, so they may be gone already. Look at the list before
            you try again.
          </p>
        )
        : null}
      {deleting
        ? (
          <DeletePeople
            lifecycle={lifecycle}
            onClose={() => {
              setDeleting(false);
              more.current?.focus();
            }}
            onDeleted={(deletion) => {
              setDeleting(false);
              settled("delete", deletion);
              // There is no such box any more when choosing is over.
              all.current?.focus();
            }}
            selection={selection}
            workspaceId={workspaceId}
          />
        )
        : null}
    </>
  );
}
