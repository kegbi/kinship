/** Choosing whom a task is for, or whose tasks to show; nobody is an answer. */

import type { RefObject } from "react";
import { FindMenu } from "@/components/ui/find-menu.tsx";
import type { Member } from "../../lib/member.ts";
import { drawPerson } from "../add/choice-picker.tsx";
import type { PersonChoice } from "../add/contact-draft.ts";
import { findPeople } from "../add/options.ts";
import type { MenuPart } from "../../components/ui/on-demand-menu.tsx";

export interface PersonMenuProps extends MenuPart {
  /** What choosing nobody in particular is called: "Everyone". */
  readonly any: string;
  /** Where the focus goes when it closes; the button unless told. */
  readonly finalFocus?: RefObject<HTMLElement | null>;
  /** What is being chosen: "Show tasks for". */
  readonly label: string;
  readonly member: Member;
  readonly onChange: (person: PersonChoice | undefined) => void;
  readonly value: PersonChoice | undefined;
}

export function PersonMenu({ member, ...menu }: PersonMenuProps) {
  return (
    <FindMenu<PersonChoice>
      {...menu}
      draw={drawPerson}
      find={findPeople(member)}
      findLabel="Find someone"
      none="Nobody by that name."
    />
  );
}
