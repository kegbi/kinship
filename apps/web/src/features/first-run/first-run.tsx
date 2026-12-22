/**
 * What Today shows while the workspace has nobody in it: a few names, each
 * with how often to be in touch, and nothing else to decide.
 *
 * Every line saves itself, the person once and then their rhythm, so pressing
 * the button again sends only what is still missing. What is saved stays in
 * its place, marked; what was refused keeps its words and says why.
 */

import {
  type KeyboardEvent,
  type Ref,
  type SubmitEvent,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createStayInTouchCadence } from "../../../../../packages/contracts/generated/auth-client.ts";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { type ApiCall, useSaveOnce } from "../../islands/core/index.ts";
import { checkIcon } from "../../lib/icons.ts";
import type { Member } from "../../lib/member.ts";
import {
  type Added,
  addPerson,
  personInput,
  splitName,
} from "../people/create/create.ts";
import { type Rhythm, RHYTHMS, rhythmWords } from "../people/create/rhythms.ts";

interface Line {
  readonly name: string;
  readonly rhythm: Rhythm | undefined;
  /** `here`: somebody with that name was added before. */
  readonly state: "failed" | "here" | "open" | "saved";
}

interface LineHandle {
  readonly focus: () => void;
  /** `lost` when no answer came, so the next line would not get one either. */
  readonly save: () => Promise<"failed" | "here" | "lost" | "saved">;
}

const EMPTY: Line = { name: "", rhythm: undefined, state: "open" };

export interface FirstRunProps {
  readonly member: Member;
  /** Everyone on the page is saved; these are they. */
  readonly onAdded: (personIds: readonly string[]) => void;
}

export function FirstRun({ member, onAdded }: FirstRunProps) {
  const [lines, setLines] = useState<readonly Line[]>([EMPTY, EMPTY, EMPTY]);
  const [busy, setBusy] = useState(false);
  const [nameless, setNameless] = useState(false);
  const handles = useRef(new Map<number, LineHandle>());
  const added = useRef<readonly string[]>([]);

  const change = (index: number, part: Partial<Line>) => {
    setNameless(false);
    setLines((current) => {
      const next = current.map((line, at) =>
        at === index ? { ...line, ...part } : line
      );
      return next.at(-1)?.name.trim() ? [...next, EMPTY] : next;
    });
  };

  const waiting = lines.flatMap((line, index) =>
    line.name.trim() && line.state !== "saved" ? [{ index, line }] : []
  );

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (waiting.length === 0) {
      if (lines.some(({ state }) => state === "saved")) {
        return onAdded(added.current);
      }
      setNameless(true);
      return handles.current.get(0)?.focus();
    }
    setBusy(true);
    let left = 0;
    for (const { index } of waiting) {
      const state = await handles.current.get(index)?.save() ?? "lost";
      change(index, { state: state === "lost" ? "failed" : state });
      if (state !== "saved") left += 1;
      if (state === "lost") break;
    }
    setBusy(false);
    if (left === 0) onAdded(added.current);
  };

  const only = (state: Line["state"]) =>
    waiting.length > 0 && waiting.every(({ line }) => line.state === state);
  const label = only("failed")
    ? "Try again"
    : only("here")
    ? "Add anyway"
    : waiting.length > 0
    ? `Add ${waiting.length} ${waiting.length === 1 ? "person" : "people"}`
    : lines.some(({ state }) => state === "saved")
    ? "Done"
    : "Add people";

  return (
    <div className="first-run">
      <h1>Who do you want to keep up with?</h1>
      <p className="first-lead">
        Start with a few names. Everything else can wait.
      </p>
      <form
        aria-busy={busy || undefined}
        autoComplete="off"
        method="post"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <ul>
          {lines.map((line, index) => (
            <NameLine
              busy={busy}
              key={index}
              line={line}
              member={member}
              number={index + 1}
              onChange={(part) => change(index, part)}
              onNext={() => handles.current.get(index + 1)?.focus()}
              onPerson={(personId) => {
                added.current = [...added.current, personId];
              }}
              ref={(handle) => {
                if (handle) handles.current.set(index, handle);
                else handles.current.delete(index);
              }}
            />
          ))}
        </ul>
        {nameless
          ? (
            <p className="field-problem" role="alert">
              Write at least one name.
            </p>
          )
          : null}
        <Button aria-disabled={busy || undefined} type="submit">{label}</Button>
      </form>
      {member.role === "member" ? null : (
        <section className="first-import">
          <h2>Already have them somewhere?</h2>
          <p>
            Bring people, notes and dates from a Monica backup, a vCard file or
            a CSV.
          </p>
          <a
            className={buttonVariants({ variant: "outline" })}
            href="/app/settings/import/new"
          >
            Import a file
          </a>
        </section>
      )}
    </div>
  );
}

function NameLine(
  { ref, ...props }: {
    readonly busy: boolean;
    readonly line: Line;
    readonly member: Member;
    readonly number: number;
    readonly onChange: (part: Partial<Line>) => void;
    readonly onNext: () => void;
    readonly onPerson: (personId: string) => void;
    readonly ref: Ref<LineHandle>;
  },
) {
  const { busy, line, number } = props;
  const { workspaceId } = props.member;
  const name = line.name.trim();
  const adding = useSaveOnce<Added | "here">();
  const keeping = useSaveOnce<unknown>();
  /** Who this line became. */
  const [personId, setPersonId] = useState<string | undefined>(undefined);
  const lost = useRef(false);
  const field = useRef<HTMLInputElement>(null);

  /** Notes whether an answer came back at all. */
  const noting = <T,>(call: ApiCall<T>): ApiCall<T> => async (signal) => {
    lost.current = true;
    const answer = await call(signal);
    lost.current = !answer.ok && answer.problem.status >= 500;
    return answer;
  };

  const save: LineHandle["save"] = async () => {
    const failed = () => lost.current ? "lost" : "failed";
    let id = personId;
    if (!id) {
      const input = personInput(splitName(name))!;
      const answer = await adding.save((requestId) =>
        noting(() =>
          addPerson({
            ...input,
            ...(line.state === "here" ? { duplicateOverride: true } : {}),
            requestId,
          }, workspaceId)
        )
      );
      if (!answer) return failed();
      if (answer === "here") return "here";
      id = answer.person.id;
      setPersonId(id);
      props.onPerson(id);
    }
    const { rhythm } = line;
    if (!rhythm) return "saved";
    const kept = await keeping.save((requestId) =>
      noting(() =>
        createStayInTouchCadence(
          { ...rhythm, personId: id, requestId },
          workspaceId,
        )
      )
    );
    return kept ? "saved" : failed();
  };

  useImperativeHandle(ref, () => ({
    focus: () => field.current?.focus(),
    save,
  }));

  if (line.state === "saved") {
    return (
      <li className="first-line first-saved">
        <span>
          <Icon path={checkIcon} />
          <span>
            {name} <span className="sr-only">is added</span>
          </span>
        </span>
        <span className="quiet">{rhythmWords(line.rhythm)}</span>
      </li>
    );
  }

  const problem = line.state === "here"
    ? `${name} is already here. Add them anyway if this is someone else.`
    : line.state !== "failed"
    ? ""
    : personId
    ? `${name} is added, but how often to be in touch isn’t saved yet. ${keeping.problem}`
    : adding.problem;
  // Enter goes on to the next name; on an empty line it saves them all.
  const enter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || !name || event.nativeEvent.isComposing) return;
    event.preventDefault();
    props.onNext();
  };

  return (
    <li className="first-line">
      <input
        aria-describedby={problem ? `first-problem-${number}` : undefined}
        aria-label={`Name ${number}`}
        disabled={personId !== undefined || (adding.locked && !busy)}
        maxLength={200}
        onChange={(event) =>
          props.onChange({ name: event.currentTarget.value, state: "open" })}
        onKeyDown={enter}
        placeholder={number === 1 ? "A name" : "Another name"}
        readOnly={busy}
        ref={field}
        value={line.name}
      />
      <select
        aria-label={`How often, ${name || `name ${number}`}`}
        disabled={busy || keeping.locked}
        onChange={(event) =>
          props.onChange({
            rhythm: RHYTHMS[Number(event.currentTarget.value)],
          })}
        value={line.rhythm ? RHYTHMS.indexOf(line.rhythm) : -1}
      >
        {RHYTHMS.map((rhythm, index) => (
          <option key={index} value={index}>{rhythmWords(rhythm)}</option>
        ))}
        <option value={-1}>{rhythmWords(undefined)}</option>
      </select>
      {problem
        ? (
          <p
            className="field-problem"
            id={`first-problem-${number}`}
            role="alert"
          >
            {problem}
          </p>
        )
        : null}
    </li>
  );
}
