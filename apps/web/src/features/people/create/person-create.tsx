/**
 * Adding one person: `/app/people/new`.
 *
 * The page draws the form with its buttons waiting, and this draws it again
 * over that at once, keeping what was typed. A first name is enough. Saving
 * makes the person first and then keeps what goes with them, so when a later
 * step fails nobody is made twice: the form says what is still missing and
 * sends only that again.
 *
 * A name that is already here stops the save with a question, because it is
 * either the same person, to be opened, or somebody else with that name.
 */

import { type SubmitEvent, useLayoutEffect, useRef, useState } from "react";
import {
  createStayInTouchCadence,
  type PeopleDirectoryPerson,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { mountIsland, useSaveOnce } from "../../../islands/core/index.ts";
import { checkIcon, chevronDownIcon } from "../../../lib/icons.ts";
import { loadMember } from "../../../lib/member.ts";
import {
  displayPersonName,
  nameInitials,
  type PersonNameOrder,
} from "../../../lib/person-name.ts";
import { readStaticForm } from "../../../lib/static-form.ts";
import { ChoiceChip } from "../../add/form-row.tsx";
import {
  type Added,
  addPerson,
  keepContact,
  looksLikeContact,
  personInput,
  sameNamed,
} from "./create.ts";
import { type Rhythm, RHYTHMS, rhythmWords } from "./rhythms.ts";

export const PEOPLE_CREATE_ISLAND = "people-create";

type Navigate = (path: string) => void;

const browserNavigate: Navigate = (path) => globalThis.location.assign(path);

export interface PersonCreateProps {
  /** The fields' starting values: what was typed, or what a link filled in. */
  readonly initial: Readonly<Record<string, string>>;
  readonly navigate?: Navigate | undefined;
}

/** Somebody who was just added, as the member reads them. */
interface Named extends Added {
  readonly name: string;
}

interface AlreadyHere {
  readonly name: string;
  readonly nameOrder: PersonNameOrder;
  readonly people: readonly PeopleDirectoryPerson[];
}

interface Problem {
  /** The field it is about; without one it is about the whole form. */
  readonly field?: "contact" | "givenName";
  readonly words: string;
}

/** Which of the things that go with somebody are saved. */
const NOTHING_KEPT = { contact: false, rhythm: false };

function fieldOf(form: HTMLFormElement, name: string): HTMLInputElement {
  return form.elements.namedItem(name) as HTMLInputElement;
}

export function PersonCreate(props: PersonCreateProps) {
  const navigate = props.navigate ?? browserNavigate;
  const [initial] = useState(props.initial);
  const [rhythm, setRhythm] = useState<Rhythm | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>(undefined);
  const [here, setHere] = useState<AlreadyHere | undefined>(undefined);
  /** They are saved, and something that goes with them may not be. */
  const [added, setAdded] = useState<Named | undefined>(undefined);
  /** Who was added before the form was emptied for the next one. */
  const [last, setLast] = useState<Named | undefined>(undefined);
  const adding = useSaveOnce<Added | "here">();
  const keepingRhythm = useSaveOnce<unknown>();
  const keepingContact = useSaveOnce<unknown>();
  const [kept, setKept] = useState(NOTHING_KEPT);
  const another = useRef(false);
  const running = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const question = useRef<HTMLDivElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  // Nobody knows whether they were saved, so the same is sent again.
  const unsure = adding.locked && !adding.busy;
  const retrying = unsure || added !== undefined;

  // They become the fields' values, not their defaults, so a reset empties
  // the form.
  useLayoutEffect(() => {
    for (const [name, value] of Object.entries(initial)) {
      const field = form.current?.elements.namedItem(name);
      if (!(field instanceof HTMLInputElement)) continue;
      if (field.type === "checkbox") field.checked = value === "on";
      else field.value = value;
    }
  }, [initial]);

  useLayoutEffect(() => {
    if (here) question.current?.focus();
  }, [here]);
  // The names cannot be changed any more, and one of them may have had it.
  useLayoutEffect(() => {
    if (retrying && !busy) submitButton.current?.focus();
  }, [busy, retrying]);
  useLayoutEffect(() => {
    if (last) fieldOf(form.current!, "givenName").focus();
  }, [last]);

  const refuse = (field: NonNullable<Problem["field"]>, words: string) => {
    setProblem({ field, words });
    fieldOf(form.current!, field).focus();
  };

  const save = async (someoneElse: boolean): Promise<void> => {
    const fields = form.current!;
    const names = {
      familyName: fieldOf(fields, "familyName").value,
      givenName: fieldOf(fields, "givenName").value,
      middleName: fieldOf(fields, "middleName").value,
      nickname: fieldOf(fields, "nickname").value,
    };
    const contact = fieldOf(fields, "contact").value.trim();
    const input = personInput(names, fieldOf(fields, "isPartial").checked);
    if (!input) return refuse("givenName", "Write at least one name.");
    if (contact && !looksLikeContact(contact)) {
      return refuse(
        "contact",
        "That doesn’t look like a phone number or an email.",
      );
    }
    const member = await loadMember();
    if (!member) {
      return setProblem({ words: "Your account didn’t load. Try again." });
    }
    const { nameOrder, workspaceId } = member;
    let person = added;
    if (!person) {
      const answer = await adding.save((requestId) => () =>
        addPerson({
          ...input,
          ...(someoneElse ? { duplicateOverride: true } : {}),
          requestId,
        }, workspaceId)
      );
      if (!answer) return;
      const name = displayPersonName(input, nameOrder);
      if (answer === "here") {
        const people = await sameNamed(input, workspaceId);
        return setHere({ name, nameOrder, people });
      }
      person = { ...answer, name };
      setAdded(person);
    }
    const { id } = person.person;
    if (rhythm && !kept.rhythm) {
      const saved = await keepingRhythm.save((requestId) => () =>
        createStayInTouchCadence(
          { ...rhythm, personId: id, requestId },
          workspaceId,
        )
      );
      if (!saved) return;
      setKept((before) => ({ ...before, rhythm: true }));
    }
    if (contact && !kept.contact) {
      const saved = await keepingContact.save(() => () =>
        keepContact(id, contact, workspaceId)
      );
      if (!saved) return;
      setKept((before) => ({ ...before, contact: true }));
    }
    if (!another.current) return navigate(person.next);
    setKept(NOTHING_KEPT);
    fields.reset();
    setRhythm(undefined);
    setAdded(undefined);
    setLast(person);
  };

  const run = async (someoneElse = false): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(undefined);
    setHere(undefined);
    setLast(undefined);
    await save(someoneElse);
    running.current = false;
    setBusy(false);
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!retrying) {
      const pressed = event.nativeEvent.submitter as HTMLButtonElement | null;
      another.current = pressed?.value === "another";
    }
    void run();
  };

  /** What was asked or refused was about words that have now changed. */
  const changed = () => {
    if (problem) setProblem(undefined);
    if (here) setHere(undefined);
  };

  const missing = keepingRhythm.problem
    ? `how often to be in touch isn’t saved yet. ${keepingRhythm.problem}`
    : keepingContact.problem
    ? `the phone or email isn’t saved yet. ${keepingContact.problem}`
    : "";
  const trouble = added && missing
    ? `${added.name} is added, but ${missing}`
    : problem?.field
    ? ""
    : problem?.words ?? adding.problem;
  const invalid = (field: Problem["field"]) =>
    problem?.field === field
      ? { "aria-describedby": `${field}-problem`, "aria-invalid": true }
      : {};
  const fieldProblem = (field: NonNullable<Problem["field"]>) =>
    problem?.field === field
      ? (
        <p className="field-problem" id={`${field}-problem`} role="alert">
          {problem.words}
        </p>
      )
      : null;

  return (
    <form
      aria-busy={busy || undefined}
      autoComplete="off"
      className="form"
      id="people-create-form"
      method="post"
      noValidate
      onInput={changed}
      onSubmit={submit}
      ref={form}
    >
      <div className="form-pairs">
        <div>
          <label>
            First name
            <input
              disabled={retrying}
              maxLength={200}
              name="givenName"
              {...invalid("givenName")}
            />
          </label>
          {fieldProblem("givenName")}
        </div>
        <label>
          Last name
          <input disabled={retrying} maxLength={200} name="familyName" />
        </label>
        <label>
          Nickname
          <input disabled={retrying} maxLength={200} name="nickname" />
        </label>
        <div>
          <label>
            Phone or email
            <input
              disabled={keepingContact.locked && !busy}
              maxLength={200}
              name="contact"
              {...invalid("contact")}
            />
          </label>
          {fieldProblem("contact")}
        </div>
      </div>
      <div aria-labelledby="people-rhythm" className="form-ask" role="group">
        <span id="people-rhythm">How often do you want to be in touch?</span>
        <div className="choices">
          {[undefined, ...RHYTHMS].map((choice) => (
            <ChoiceChip
              disabled={keepingRhythm.locked || kept.rhythm}
              key={rhythmWords(choice)}
              on={choice === rhythm}
              onChoose={() => setRhythm(choice)}
            >
              {rhythmWords(choice)}
            </ChoiceChip>
          ))}
        </div>
      </div>
      <details
        className="form-more"
        open={Boolean(initial.middleName || initial.isPartial)}
      >
        <summary className="add-more">
          More
          <Icon path={chevronDownIcon} />
        </summary>
        <div className="form-pairs">
          <label>
            Middle name
            <input disabled={retrying} maxLength={200} name="middleName" />
          </label>
          <label>
            <input disabled={retrying} name="isPartial" type="checkbox" />
            I don’t know their full name
          </label>
        </div>
      </details>
      {trouble ? <p className="problem" role="alert">{trouble}</p> : null}
      {here
        ? (
          <div
            aria-labelledby="people-here"
            className="already-here"
            ref={question}
            role="group"
            tabIndex={-1}
          >
            <p id="people-here">
              <b>{here.name}</b> is already here.
            </p>
            <div className="form-actions">
              {here.people.map((person) => {
                const name = displayPersonName(person, here.nameOrder);
                return (
                  <a
                    className={buttonVariants({
                      variant: "outline",
                      wrap: true,
                    })}
                    href={`/app/people/${person.id}`}
                    key={person.id}
                  >
                    <Avatar
                      avatar={person.avatar}
                      initials={nameInitials(name)}
                      size="xs"
                    />
                    Open {name}
                  </a>
                );
              })}
              <Button onClick={() => void run(true)} variant="outline">
                Add anyway
              </Button>
            </div>
          </div>
        )
        : (
          <div className="form-actions">
            <Button disabled={busy} ref={submitButton} type="submit">
              {retrying && !busy ? "Try again" : "Add person"}
            </Button>
            {added
              ? (
                <a
                  className={buttonVariants({ variant: "outline", wrap: true })}
                  href={added.next}
                >
                  Open {added.name}
                </a>
              )
              : (
                <Button
                  disabled={busy || retrying}
                  type="submit"
                  value="another"
                  variant="ghost"
                >
                  Add and start another
                </Button>
              )}
          </div>
        )}
      <p className="just-added" role="status">
        {last
          ? (
            <>
              <Icon path={checkIcon} />
              <span>
                <a href={last.next}>{last.name}</a> is added.
              </span>
            </>
          )
          : null}
      </p>
    </form>
  );
}

/**
 * Draws the form over the one the page drew (`[data-people-create]`) and
 * answers the function that takes it off again. What was typed carries over;
 * otherwise a first and a last name may come from the address.
 */
export function mountPeopleCreate(
  root: ParentNode = document,
  navigate?: Navigate,
): () => void {
  const region = root.querySelector<HTMLElement>("[data-people-create]");
  if (!region) return () => undefined;
  const typed = readStaticForm(
    region.querySelector<HTMLFormElement>("#people-create-form"),
  );
  const address = new URLSearchParams(globalThis.location.search);
  const initial: Record<string, string> = {};
  for (const name of ["givenName", "familyName"] as const) {
    initial[name] = address.get(name) ?? "";
  }
  for (const [name, value] of Object.entries(typed.values)) {
    if (value) initial[name] = value;
  }
  const unmount = mountIsland(
    region,
    PEOPLE_CREATE_ISLAND,
    <PersonCreate initial={initial} navigate={navigate} />,
  );
  typed.restoreFocus(region);
  return unmount;
}
