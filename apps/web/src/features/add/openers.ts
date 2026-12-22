/**
 * The buttons that add something from anywhere, and what each asks for.
 *
 * `data-add` names the form: `contact` for something that happened with
 * someone, `task`, or `reminder`. A button may also say which kind of contact
 * to start with (`data-kind`) and who it is about (`data-person-id` with
 * `data-person-name` and how they are drawn); on a person's page, the page
 * says that for every button (`[data-page-person]`). The shell's loader and
 * the island both read an opener here, so a button means the same before and
 * after the island loads.
 */

import type { PersonChoice } from "./contact-draft.ts";

export const ADD_OPENER = "button[data-add]";

export type AddForm = "contact" | "reminder" | "task";
export type ContactKind = "activity" | "call" | "conversation" | "note";

const FORMS: readonly string[] = ["contact", "reminder", "task"];
const KINDS: readonly string[] = ["activity", "call", "conversation", "note"];

export interface AddRequest {
  readonly form: AddForm;
  readonly kind?: ContactKind | undefined;
  readonly opener: HTMLButtonElement;
  readonly person?: PersonChoice | undefined;
}

/** The attributes that say who a button or a page is about. */
export function personData(person: PersonChoice): Record<string, string> {
  return {
    "data-person-id": person.id,
    "data-person-name": person.name,
    ...(person.avatar ? { "data-person-color": person.avatar.color } : {}),
    ...(person.avatar?.imageUrl
      ? { "data-person-image": person.avatar.imageUrl }
      : {}),
  };
}

function personOf(
  data: DOMStringMap | undefined,
): PersonChoice | undefined {
  const { personColor, personId, personImage, personName } = data ?? {};
  if (!personId || !personName) return undefined;
  return {
    id: personId,
    name: personName,
    ...(personColor
      ? {
        avatar: {
          color: personColor,
          ...(personImage ? { imageUrl: personImage } : {}),
        },
      }
      : {}),
  };
}

export function addRequest(opener: HTMLButtonElement): AddRequest {
  const { add, kind } = opener.dataset;
  const page = document.querySelector<HTMLElement>("[data-page-person]");
  return {
    form: FORMS.includes(add ?? "") ? add as AddForm : "contact",
    kind: KINDS.includes(kind ?? "") ? kind as ContactKind : undefined,
    opener,
    person: personOf(opener.dataset) ?? personOf(page?.dataset),
  };
}

/** The enabled opener an event started on, if it did on one. */
export function openerOf(
  target: EventTarget | null,
): HTMLButtonElement | undefined {
  const opener = target instanceof Element
    ? target.closest<HTMLButtonElement>(ADD_OPENER)
    : null;
  return opener && !opener.disabled ? opener : undefined;
}
