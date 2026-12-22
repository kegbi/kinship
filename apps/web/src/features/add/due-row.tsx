/** Choosing when a task is due: today and tomorrow in one press, or any day. */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { addDays } from "../../lib/when.ts";
import { type Due, dueChoice } from "./due.ts";
import { ChoiceChip, FormRow } from "./form-row.tsx";

export interface DueRowProps {
  readonly disabled?: boolean;
  readonly onChange: (due: Due | undefined) => void;
  readonly today: string;
  readonly value: Due | undefined;
}

export function DueRow(props: DueRowProps) {
  const { disabled, today, value } = props;
  const [picking, setPicking] = useState(
    dueChoice(value, today) === "date",
  );
  const dayField = useRef<HTMLInputElement>(null);
  const choice = picking ? "date" : dueChoice(value, today);
  const pick = (due: Due | undefined) => {
    setPicking(false);
    props.onChange(due);
  };
  const chip = { disabled: disabled === true };
  return (
    <FormRow label="Due">
      <ChoiceChip
        {...chip}
        on={choice === "none"}
        onChoose={() => pick(undefined)}
      >
        No date
      </ChoiceChip>
      <ChoiceChip
        {...chip}
        on={choice === "today"}
        onChoose={() => pick({ day: today, time: "" })}
      >
        Today
      </ChoiceChip>
      <ChoiceChip
        {...chip}
        on={choice === "tomorrow"}
        onChoose={() => pick({ day: addDays(today, 1), time: "" })}
      >
        Tomorrow
      </ChoiceChip>
      {choice === "date"
        ? (
          <>
            <input
              aria-label="Due on"
              className="choice-field"
              disabled={disabled}
              onChange={(event) => {
                const day = event.currentTarget.value;
                props.onChange(
                  day ? { day, time: value?.time ?? "" } : undefined,
                );
              }}
              ref={dayField}
              type="date"
              value={value?.day ?? ""}
            />
            <input
              aria-label="At, if the time matters"
              className="choice-time"
              disabled={disabled === true || !value?.day}
              onChange={(event) =>
                value &&
                props.onChange({ ...value, time: event.currentTarget.value })}
              type="time"
              value={value?.time ?? ""}
            />
          </>
        )
        : (
          <ChoiceChip
            {...chip}
            on={false}
            onChoose={() => {
              flushSync(() => setPicking(true));
              dayField.current?.focus();
            }}
          >
            Pick a date
          </ChoiceChip>
        )}
    </FormRow>
  );
}
