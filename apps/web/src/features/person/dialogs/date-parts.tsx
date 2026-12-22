/**
 * A day of which any part may be unknown. Three small fields stand in the
 * order the member's language writes a date; what is left empty is simply not
 * known, so nobody has to say how precise a date is.
 */

import type { ImportantDate } from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { PartialDate } from "../dates.ts";
import { formatDay, sentence } from "../../../lib/when.ts";
import { textOf } from "./fields.tsx";

type Part = "day" | "month" | "year";
const PARTS: readonly Part[] = ["day", "month", "year"];

/** Which of the three comes first where the member lives. */
export function partOrder(locale: string): readonly Part[] {
  const order = new Intl.DateTimeFormat(locale, { dateStyle: "long" })
    .formatToParts(new Date()).map(({ type }) => type);
  return [...PARTS].sort((left, right) =>
    order.indexOf(left) - order.indexOf(right)
  );
}

export function DateParts(
  { date, locale, onYear }: {
    readonly date?: PartialDate | undefined;
    readonly locale: string;
    /** Whether a year is written. */
    readonly onYear?: (has: boolean) => void;
  },
) {
  const fields = {
    day: (
      <label key="day">
        Day
        <input
          autoComplete="off"
          defaultValue={date?.day}
          inputMode="numeric"
          maxLength={2}
          name="day"
        />
      </label>
    ),
    month: (
      <label className="date-month" key="month">
        Month
        <select defaultValue={date?.month ?? ""} name="month">
          <option value="">Not known</option>
          {Array.from(
            { length: 12 },
            (_, index) => (
              <option key={index} value={index + 1}>
                {sentence(
                  formatDay(
                    `2000-${String(index + 1).padStart(2, "0")}-01`,
                    locale,
                    { month: "long" },
                  ),
                )}
              </option>
            ),
          )}
        </select>
      </label>
    ),
    year: (
      <label key="year">
        Year
        <input
          autoComplete="off"
          defaultValue={date?.year}
          inputMode="numeric"
          maxLength={4}
          name="year"
          onChange={(event) => onYear?.(event.target.value.trim() !== "")}
        />
      </label>
    ),
  };
  return (
    <fieldset className="date-parts">
      <legend className="sr-only">Date</legend>
      {partOrder(locale).map((part) => fields[part])}
    </fieldset>
  );
}

const PRECISIONS: Readonly<Record<string, ImportantDate["precision"]>> = {
  "": "unknown",
  day: "day",
  "day month": "month_day",
  "day month year": "full",
  month: "month",
  "month year": "year_month",
  year: "year",
};

/** The date as it was written, or what is wrong with it. */
export function readDate(
  fields: FormData,
): PartialDate | { readonly problem: string } {
  const read = PARTS.map((part) => [part, textOf(fields, part)] as const)
    .filter(([, text]) => text);
  if (read.some(([, text]) => !/^\d+$/u.test(text))) {
    return { problem: "Write the day and the year in numbers." };
  }
  const { day, month, year } = Object.fromEntries(
    read.map(([part, text]) => [part, Number(text)]),
  ) as { [Key in Part]?: number };
  if (day !== undefined && year !== undefined && month === undefined) {
    return { problem: "Choose the month too, or leave out the day." };
  }
  // 29 February exists wherever the year is not known.
  const last = month === undefined
    ? 31
    : new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate();
  if (day !== undefined && (day < 1 || day > last)) {
    return { problem: "There is no such day. Check the date." };
  }
  if (year !== undefined && year < 1) return { problem: "Check the year." };
  return {
    ...(day === undefined ? {} : { day }),
    ...(month === undefined ? {} : { month }),
    precision: PRECISIONS[read.map(([part]) => part).join(" ")]!,
    ...(year === undefined ? {} : { year }),
  };
}
