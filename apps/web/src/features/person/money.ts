/**
 * Gifts and money between the member and one person: what each line says, and
 * who owes whom once the open debts are added up.
 */

import type {
  Debt,
  Gift,
  RecurringDebt,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { formatDay } from "../../lib/when.ts";

/** "$45.00"; a plain number when nobody said which currency. */
export function moneyWords(
  amount: string,
  currency: string | undefined,
  locale: string,
): string {
  const value = Number(amount);
  return new Intl.NumberFormat(
    locale,
    currency
      ? { currency, currencyDisplay: "narrowSymbol", style: "currency" }
      : { maximumFractionDigits: 2 },
  ).format(value);
}

/** The sign `locale` puts before the cents. */
function pointOf(locale: string): "," | "." {
  return new Intl.NumberFormat(locale).format(1.5).includes(",") ? "," : ".";
}

/**
 * What was typed, as the API takes it. A dot or a comma that is not the point
 * where the member lives groups the digits when they stand in groups, so
 * "1,200" is not one dollar twenty; elsewhere it is taken for the point.
 */
export function readAmount(typed: string, locale: string): string | undefined {
  const text = typed.replaceAll(/[\s’']/gu, "");
  const [whole = "", ...rest] = text.split(pointOf(locale));
  const amount = /^\d{1,3}(?:[.,]\d{2,3})*[.,]\d{3}$/u.test(whole)
    ? [whole.replaceAll(/[.,]/gu, ""), ...rest].join(".")
    : text.replace(",", ".");
  return /^\d{1,15}(?:\.\d{1,4})?$/u.test(amount) ? amount : undefined;
}

/** "45.5000" as one would type it: "45.50"; "45.0000" is "45". */
export function plainAmount(amount: string, locale: string): string {
  const [whole = "", rest = ""] = amount.split(".");
  const part = rest.replace(/0+$/u, "");
  return part ? whole + pointOf(locale) + part.padEnd(2, "0") : whole;
}

/** Money is counted in the smallest part the API keeps, never in floats. */
const PARTS = 10_000n;

function parts(amount: string): bigint {
  const [whole = "0", rest = ""] = amount.split(".");
  return BigInt(whole) * PARTS + BigInt(rest.padEnd(4, "0"));
}

export interface Balance {
  readonly amount: string;
  readonly currency: string;
  /** They owe the member; otherwise the member owes them. */
  readonly theirs: boolean;
}

/** What the open debts come to, one line for each currency that is not even. */
export function balances(debts: readonly Debt[]): readonly Balance[] {
  const sums = new Map<string, bigint>();
  for (const debt of debts) {
    if (debt.status !== "open" || !debt.currencyCode) continue;
    const signed = debt.direction === "they_owe"
      ? parts(debt.amount)
      : -parts(debt.amount);
    sums.set(debt.currencyCode, (sums.get(debt.currencyCode) ?? 0n) + signed);
  }
  return [...sums].filter(([, sum]) => sum !== 0n).map(([currency, sum]) => {
    const size = sum < 0n ? -sum : sum;
    return {
      amount: `${size / PARTS}.${String(size % PARTS).padStart(4, "0")}`,
      currency,
      theirs: sum > 0n,
    };
  });
}

/** "You owe $95.50", "John owes €20.00". */
export function balanceWords(
  debts: readonly Debt[],
  name: string,
  locale: string,
): string {
  return balances(debts).map(({ amount, currency, theirs }) =>
    `${theirs ? `${name} owes` : "You owe"} ${
      moneyWords(amount, currency, locale)
    }`
  ).join(" · ");
}

export const GIFT_STATES: Readonly<Record<Gift["status"], string>> = {
  archived: "Archived",
  given: "Given",
  idea: "Idea",
  planned: "Planned",
  received: "Received",
};

/** What a gift can become from where it is. */
export const NEXT_GIFT_STATES: Readonly<
  Record<Gift["status"], readonly Gift["status"][]>
> = {
  archived: [],
  given: ["archived"],
  idea: ["planned", "given", "received", "archived"],
  planned: ["given", "received", "archived"],
  received: ["archived"],
};

/** The verb of a menu item that takes a gift there. */
export const GIFT_MOVES: Readonly<Record<Gift["status"], string>> = {
  archived: "Archive",
  given: "Mark as given",
  idea: "Mark as an idea",
  planned: "Mark as planned",
  received: "Mark as received",
};

export type MoneyRow =
  | { readonly debt: Debt; readonly is: "debt" }
  | { readonly gift: Gift; readonly is: "gift" }
  | { readonly is: "rule"; readonly rule: RecurringDebt };

/** What still matters first, then what was given; the rest is history. */
export function moneyRows(
  list: {
    readonly debts: readonly Debt[];
    readonly gifts: readonly Gift[];
    readonly recurringDebts: readonly RecurringDebt[];
  },
): { readonly now: readonly MoneyRow[]; readonly past: readonly MoneyRow[] } {
  const gifts = (...states: readonly Gift["status"][]) =>
    list.gifts.filter(({ status }) => states.includes(status))
      .map((gift): MoneyRow => ({ gift, is: "gift" }));
  const debts = (open: boolean) =>
    list.debts.filter(({ status }) => (status === "open") === open)
      .map((debt): MoneyRow => ({ debt, is: "debt" }));
  return {
    now: [
      ...debts(true),
      ...list.recurringDebts.map((rule): MoneyRow => ({ is: "rule", rule })),
      ...gifts("idea", "planned"),
      ...gifts("given", "received"),
    ],
    past: [...debts(false), ...gifts("archived")],
  };
}

/** "every month on the 1st, next 1 January". */
export function ruleWords(rule: RecurringDebt, locale: string): string {
  const { intervalMonths: months, nextOccurrenceOn: next } = rule;
  const every = months === 12
    ? "every year"
    : months % 12 === 0
    ? `every ${months / 12} years`
    : months === 1
    ? "every month"
    : `every ${months} months`;
  if (!rule.active) return `${every}, paused`;
  return next
    ? `${every}, next ${
      formatDay(next, locale, { day: "numeric", month: "long" })
    }`
    : `${every}, ended`;
}
