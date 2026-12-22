/**
 * How often a reminder comes again: one of the usual rhythms, or any number
 * of days, weeks, months, or years.
 */

import { useState } from "react";
import type { ReminderCreateInput } from "../../../../../packages/contracts/generated/auth-client.ts";
import { everyWords, instantAt, sentence } from "../../lib/when.ts";
import { FormRow } from "./form-row.tsx";

export type Rhythm = Pick<
  ReminderCreateInput,
  "recurrenceInterval" | "recurrenceUnit"
>;
type Unit = Exclude<Rhythm["recurrenceUnit"], "none">;

const UNITS: readonly (readonly [Unit, string])[] = [
  ["day", "days"],
  ["week", "weeks"],
  ["month", "months"],
  ["year", "years"],
];

const keyOf = ({ recurrenceInterval, recurrenceUnit }: Rhythm) =>
  recurrenceUnit === "none"
    ? "none"
    : `${recurrenceInterval} ${recurrenceUnit}`;
const every = (recurrenceInterval: number, recurrenceUnit: Unit): Rhythm => ({
  recurrenceInterval,
  recurrenceUnit,
});

export const ONCE: Rhythm = { recurrenceInterval: 1, recurrenceUnit: "none" };
const USUAL: readonly Rhythm[] = [
  ONCE,
  every(1, "week"),
  every(2, "week"),
  every(1, "month"),
  every(3, "month"),
  every(6, "month"),
  every(1, "year"),
];

export function sameRhythm(left: Rhythm, right: Rhythm | undefined): boolean {
  return right !== undefined && keyOf(left) === keyOf(right);
}

/** The number in `text`, when it is one the API takes. */
export function readCount(text: string): number | undefined {
  const count = Number(text);
  return Number.isInteger(count) && count >= 1 && count <= 100
    ? count
    : undefined;
}

export const NO_COUNT = "Choose a number from 1 to 100.";

/** What is wrong with when it should remind, before anything is sent. */
export function whenProblem(
  day: string,
  time: string,
  rhythm: Rhythm | undefined,
  timeZone: string,
): string | undefined {
  if (!rhythm) return NO_COUNT;
  const at = instantAt(`${day}T${time}`, timeZone);
  // The server would keep one that is over, and never remind of it.
  return !at ||
      rhythm.recurrenceUnit === "none" && Date.parse(at) <= Date.now()
    ? "Pick a day and time that are still to come."
    : undefined;
}

/** "3" and "weeks", for a rhythm that is none of the usual ones. */
export function EveryFields(
  { count, disabled = false, onChange, unit }: {
    readonly count: string;
    readonly disabled?: boolean;
    readonly onChange: (count: string, unit: Unit) => void;
    readonly unit: Unit;
  },
) {
  return (
    <>
      <input
        aria-label="How many"
        className="choice-time"
        disabled={disabled}
        inputMode="numeric"
        maxLength={3}
        onChange={(event) => onChange(event.target.value.trim(), unit)}
        style={{ width: "4rem" }}
        value={count}
      />
      <select
        aria-label="Days, weeks, months, or years"
        className="chip"
        disabled={disabled}
        onChange={(event) => onChange(count, event.target.value as Unit)}
        value={unit}
      >
        {UNITS.map(([value, words]) => (
          <option key={value} value={value}>{words}</option>
        ))}
      </select>
    </>
  );
}

export function RepeatRow(
  { disabled = false, first = ONCE, onChange }: {
    readonly disabled?: boolean;
    /** How it is when the form opens. */
    readonly first?: Rhythm;
    /** Nothing, while the number is none from 1 to 100. */
    readonly onChange: (rhythm: Rhythm | undefined) => void;
  },
) {
  const [key, setKey] = useState(() =>
    USUAL.some((usual) => sameRhythm(usual, first)) ? keyOf(first) : "other"
  );
  const [count, setCount] = useState(String(first.recurrenceInterval));
  const [unit, setUnit] = useState<Unit>(
    first.recurrenceUnit === "none" ? "month" : first.recurrenceUnit,
  );
  const other = (nextCount: string, nextUnit: Unit) => {
    setCount(nextCount);
    setUnit(nextUnit);
    const read = readCount(nextCount);
    onChange(read ? every(read, nextUnit) : undefined);
  };
  return (
    <FormRow label="Repeat">
      <select
        aria-label="Repeat"
        className="chip"
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          setKey(next);
          if (next === "other") other(count, unit);
          else onChange(USUAL.find((usual) => keyOf(usual) === next));
        }}
        value={key}
      >
        {USUAL.map((usual) => (
          <option key={keyOf(usual)} value={keyOf(usual)}>
            {usual.recurrenceUnit === "none" ? "Doesn’t repeat" : sentence(
              everyWords(usual.recurrenceInterval, usual.recurrenceUnit),
            )}
          </option>
        ))}
        <option value="other">Another</option>
      </select>
      {key === "other"
        ? (
          <>
            <span>every</span>
            <EveryFields
              count={count}
              disabled={disabled}
              onChange={other}
              unit={unit}
            />
          </>
        )
        : null}
    </FormRow>
  );
}
