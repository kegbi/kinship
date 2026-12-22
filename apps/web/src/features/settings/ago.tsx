/** When something was or will be, in words; the exact time is in its title. */

import { type Member, todayOf } from "../../lib/member.ts";
import {
  agoWords,
  aheadWords,
  dayOf,
  daysBetween,
  exactTime,
  shortDate,
} from "../../lib/when.ts";

interface InstantProps {
  readonly instant: string;
  readonly member: Member;
}

export function Ago({ instant, member }: InstantProps) {
  const day = dayOf(instant, member.effectiveTimezone);
  const today = todayOf(member);
  return (
    <time dateTime={instant} title={exactTime(instant, member)}>
      {daysBetween(day, today) < 14
        ? agoWords(day, today)
        : shortDate(day, today, member.locale)}
    </time>
  );
}

/** Until when something holds: "tomorrow", "Thursday", "9 Jan". */
export function Until({ instant, member }: InstantProps) {
  return (
    <time dateTime={instant} title={exactTime(instant, member)}>
      {aheadWords(
        dayOf(instant, member.effectiveTimezone),
        todayOf(member),
        member.locale,
      )}
    </time>
  );
}
