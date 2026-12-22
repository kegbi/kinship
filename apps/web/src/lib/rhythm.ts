/**
 * How often a member means to be in touch with somebody, and how much of that
 * time is left. The ring around a portrait and the words beside it are both
 * read here, so they always say the same thing.
 */

import type { AvatarRing } from "../components/ui/avatar.tsx";
import type { TimePreferences } from "./time-presentation.ts";
import {
  aheadWords,
  dayOf,
  daysBetween,
  everyWords,
  formatDay,
  lateWords,
} from "./when.ts";

/** The parts of a stay-in-touch cadence every answer carries. */
export interface Rhythm {
  readonly intervalCount: number;
  readonly intervalUnit: "day" | "month" | "week" | "year";
  readonly nextDueAt: string;
}

const UNIT_DAYS = { day: 1, month: 30.44, week: 7, year: 365.25 };

/** Days until the next contact is due; negative once that has passed. */
function daysLeft(
  rhythm: Rhythm,
  today: string,
  member: TimePreferences,
): number {
  return daysBetween(today, dayOf(rhythm.nextDueAt, member.effectiveTimezone));
}

export function ringOf(
  rhythm: Rhythm | undefined,
  today: string,
  member: TimePreferences,
): AvatarRing | undefined {
  if (!rhythm) return undefined;
  const left = daysLeft(rhythm, today, member);
  const whole = rhythm.intervalCount * UNIT_DAYS[rhythm.intervalUnit];
  return {
    late: left < 0,
    left: Math.max(0, Math.min(100, Math.round(left / whole * 100))),
  };
}

export interface RhythmWords {
  /** "every 2 weeks". */
  readonly every: string;
  readonly late: boolean;
  /** "next by 3 January", "due today", "2 weeks late". */
  readonly next: string;
}

export function rhythmWords(
  rhythm: Rhythm,
  today: string,
  member: TimePreferences,
): RhythmWords {
  const left = daysLeft(rhythm, today, member);
  const day = dayOf(rhythm.nextDueAt, member.effectiveTimezone);
  const next = left < 0
    ? lateWords(day, today)
    : left === 0
    ? "due today"
    : left < 7
    ? `next by ${aheadWords(day, today, member.locale)}`
    : `next by ${
      formatDay(day, member.locale, {
        day: "numeric",
        month: "long",
        ...(left > 300 ? { year: "numeric" } : {}),
      })
    }`;
  return {
    every: everyWords(rhythm.intervalCount, rhythm.intervalUnit),
    late: left < 0,
    next,
  };
}
