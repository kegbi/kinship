import { describe, expect, it } from "vitest";
import type { Debt } from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  balances,
  balanceWords,
  moneyRows,
  moneyWords,
  plainAmount,
  readAmount,
  ruleWords,
} from "./money.ts";

const at = "2026-12-21T12:00:00Z";
const debt = (
  amount: string,
  direction: Debt["direction"],
  rest: Partial<Debt> = {},
): Debt => ({
  amount,
  createdAt: at,
  currencyCode: "USD",
  direction,
  id: `${direction} ${amount}`,
  personId: "john",
  status: "open",
  updatedAt: at,
  ...rest,
});

describe("money between two people", () => {
  it("adds up what is open, one currency at a time", () => {
    const debts = [
      debt("120.0000", "i_owe"),
      debt("24.5000", "they_owe"),
      debt("999.0000", "they_owe", { status: "settled" }),
      debt("0.1", "they_owe", { currencyCode: "EUR" }),
      debt("0.2", "they_owe", { currencyCode: "EUR" }),
    ];
    expect(balances(debts)).toEqual([
      { amount: "95.5000", currency: "USD", theirs: false },
      { amount: "0.3000", currency: "EUR", theirs: true },
    ]);
    expect(balanceWords(debts, "John", "en-US")).toBe(
      "You owe $95.50 · John owes €0.30",
    );
    expect(
      balanceWords([debt("5", "i_owe"), debt("5", "they_owe")], "John", "en"),
    ).toBe("");
  });

  it("writes an amount the way its currency is written", () => {
    expect(moneyWords("1200.0000", "JPY", "en-US")).toBe("¥1,200");
    expect(moneyWords("12.5000", undefined, "en-US")).toBe("12.5");
  });

  it("keeps what is over out of the way", () => {
    const gift = (status: "archived" | "given" | "idea") => ({
      createdAt: at,
      id: status,
      name: status,
      personId: "john",
      status,
      updatedAt: at,
    });
    const { now, past } = moneyRows({
      debts: [debt("1", "i_owe", { status: "settled" }), debt("2", "i_owe")],
      gifts: [gift("archived"), gift("given"), gift("idea")],
      recurringDebts: [],
    });
    const names = (rows: typeof now) =>
      rows.map((row) =>
        row.is === "gift"
          ? row.gift.name
          : row.is === "debt"
          ? row.debt.amount
          : ""
      );
    expect(names(now)).toEqual(["2", "idea", "given"]);
    expect(names(past)).toEqual(["1", "archived"]);
  });

  it("says when a rule comes round again", () => {
    const rule = {
      active: true,
      amount: "50",
      createdAt: at,
      currencyCode: "USD",
      dayOfMonth: 1,
      direction: "i_owe" as const,
      id: "rule",
      intervalMonths: 1,
      nextOccurrenceOn: "2027-01-01",
      personId: "john",
      startsOn: "2026-01-01",
      updatedAt: at,
    };
    expect(ruleWords(rule, "en-GB")).toBe("every month, next 1 January");
    expect(ruleWords({ ...rule, active: false, intervalMonths: 24 }, "en-GB"))
      .toBe("every 2 years, paused");
  });
});

it("reads an amount the way it is written where the member lives", () => {
  const read = (locale: string, ...typed: readonly string[]) =>
    typed.map((text) => readAmount(text, locale));
  expect(read("en-US", "45", "45,5", "1,000", "1,234.50", "1 200.50")).toEqual([
    "45",
    "45.5",
    "1000",
    "1234.50",
    "1200.50",
  ]);
  expect(read("de-DE", "1.000", "1.234,50", "45.50")).toEqual([
    "1000",
    "1234.50",
    "45.50",
  ]);
  expect(read("de-AT", "1.000")).toEqual(["1000"]);
  expect(read("de-CH", "1’200.50")).toEqual(["1200.50"]);
  expect(read("en-IN", "1,00,000")).toEqual(["100000"]);
  expect(read("en-US", "-3", "ten", "", "1.2.3", "1.000,50")).toEqual(
    Array(5).fill(undefined),
  );
});

it("shows an amount back so that reading it again changes nothing", () => {
  const amounts = ["45.0000", "45.5000", "0.1234", "1.1250", "1000.0000"];
  expect(amounts.map((amount) => plainAmount(amount, "en-US"))).toEqual(
    ["45", "45.50", "0.1234", "1.125", "1000"],
  );
  for (const locale of ["en-US", "de-DE", "fr-FR", "de-CH"]) {
    for (const amount of amounts) {
      expect(Number(readAmount(plainAmount(amount, locale), locale)))
        .toBe(Number(amount));
    }
  }
});
