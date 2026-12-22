/** By when: today and tomorrow in one press, or any day, with a time. */

import { type RefObject, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover.tsx";
import { addDays } from "../../lib/when.ts";
import type { Due } from "../add/due.ts";
import type { MenuPart } from "../../components/ui/on-demand-menu.tsx";

export interface DueMenuProps extends MenuPart {
  /** Where the focus goes when it closes. */
  readonly finalFocus: RefObject<HTMLElement | null>;
  readonly onChange: (due: Due | undefined) => void;
  readonly today: string;
  readonly value: Due | undefined;
}

export function DueMenu(props: DueMenuProps) {
  const { onChange, today, value } = props;
  const [open, setOpen] = useState(false);
  const choices: readonly (readonly [string, Due | undefined])[] = [
    ["Today", { day: today, time: "" }],
    ["Tomorrow", { day: addDays(today, 1), time: "" }],
    ...(value ? [["No date", undefined] as const] : []),
  ];
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        disabled={props.disabled === true}
        render={props.trigger}
      />
      <PopoverContent aria-label="Due" finalFocus={props.finalFocus}>
        {choices.map(([name, due]) => (
          <button
            className="menu-item"
            key={name}
            onClick={() => {
              onChange(due);
              setOpen(false);
            }}
            type="button"
          >
            {name}
          </button>
        ))}
        <div className="menu-line" />
        <form
          className="task-due-exact"
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            // The line this belongs to is a form as well.
            event.stopPropagation();
            setOpen(false);
          }}
        >
          <label>
            On
            <input
              onChange={(event) => {
                const day = event.currentTarget.value;
                onChange(day ? { day, time: value?.time ?? "" } : undefined);
              }}
              type="date"
              value={value?.day ?? ""}
            />
          </label>
          <label>
            At
            <input
              disabled={!value}
              onChange={(event) =>
                value &&
                onChange({ ...value, time: event.currentTarget.value })}
              type="time"
              value={value?.time ?? ""}
            />
          </label>
          <Button type="submit" variant="outline">Done</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
