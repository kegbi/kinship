/**
 * The reminder rules a workspace starts with, by days before a date.
 *
 * A new workspace is told a week ahead, and finds the month ready to turn on.
 * One that has kept dates without any rule is offered the same two with both
 * turned off, because an active rule adds a notice to every date it keeps.
 */
export const STARTING_REMINDER_RULES: readonly {
  readonly daysBefore: number;
  readonly isActive: boolean;
}[] = [
  { daysBefore: 7, isActive: true },
  { daysBefore: 30, isActive: false },
];
