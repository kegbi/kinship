import { FindMenu } from "@/components/ui/find-menu.tsx";
import type { Member } from "../../lib/member.ts";
import { drawPerson } from "../add/choice-picker.tsx";
import type { PersonChoice } from "../add/contact-draft.ts";
import { findPeople } from "../add/options.ts";
import type { MenuPart } from "../../components/ui/on-demand-menu.tsx";

export interface AboutMenuProps extends MenuPart {
  readonly member: Member;
  readonly onChoose: (person: PersonChoice | undefined) => void;
  readonly value: PersonChoice | undefined;
}

/** Choosing the one person the history is to be about. */
export function AboutMenu(props: AboutMenuProps) {
  return (
    <FindMenu<PersonChoice>
      any="Anyone"
      draw={drawPerson}
      find={findPeople(props.member)}
      findLabel="Find someone"
      label="Show what is about"
      none="Nobody by that name."
      onChange={props.onChoose}
      trigger={props.trigger}
      value={props.value}
    />
  );
}
