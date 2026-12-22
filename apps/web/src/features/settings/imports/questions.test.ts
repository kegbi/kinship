import { expect, it } from "vitest";
import type { ImportReport } from "../../../../../../packages/contracts/generated/auth-client.ts";
import {
  answered,
  debtAmount,
  firstAnswers,
  monicaChoices,
  typeDecisions,
} from "./questions.ts";

const type = (key: string, count: number) => ({
  canCreate: true,
  count,
  key,
  kind: "custom" as const,
  name: key,
});
const report: ImportReport = {
  contactMethodTypes: {
    existingTypes: [],
    proposals: [type("chat", 1), type("mapped", 2), type("unused", 0)],
  },
  counts: {
    contacts: 1,
    legacyCredentialsDiscarded: 0,
    missingFiles: 0,
    orphans: 0,
    unsupported: 0,
  },
  diagnostics: [],
  monicaChoices: {
    contacts: ["1", "2", "3"].map((sourceKey) => ({
      contactName: "Jane Doe",
      sourceGender: "9",
      sourceKey,
    })),
    currencies: ["EUR"],
    currencyMinorUnits: { EUR: 2 },
    debts: [{
      contactName: "Jane Doe",
      minorUnits: false,
      rawAmount: "5",
      sourceKey: "7",
    }],
    genders: [],
  },
};

it("asks until everything is answered, and then says it as the API reads it", () => {
  const open = firstAnswers(report, "Europe/Paris");
  const some = {
    ...open,
    currencies: { 7: "EUR" },
    genders: { 1: "unspecified", 2: "source:4", 3: "create" },
    types: { ...open.types, chat: "create", mapped: "type-1" },
  };
  const all = { ...some, genderNames: { 3: " Two-spirit " } };
  expect(answered(report, open)).toBe(false);
  expect(answered(report, some)).toBe(false);
  expect(answered(report, all)).toBe(true);
  expect(answered(report, { ...all, timezone: "Nowhere" })).toBe(false);

  expect(typeDecisions(report, all)).toEqual([
    { action: "create", sourceKey: "chat" },
    { action: "map", sourceKey: "mapped", typeId: "type-1" },
    { action: "skip", sourceKey: "unused" },
  ]);
  expect(monicaChoices(report, all)).toEqual({
    currencies: [{ currencyCode: "EUR", sourceKey: "7" }],
    genders: [
      { action: "unspecified", sourceKey: "1" },
      { action: "source", genderId: "4", sourceKey: "2" },
      { action: "create", name: "Two-spirit", sourceKey: "3" },
    ],
    timezone: "Europe/Paris",
  });
});

it("never recalculates a debt, however long its number is", () => {
  const digits = { JPY: 0, RUB: 2 };
  const plain = { minorUnits: false, rawAmount: "56000.25" };
  const coins = { minorUnits: true, rawAmount: "9007199254740993" };
  expect(debtAmount(plain, "RUB", digits)).toBe("56000.25 RUB");
  expect(debtAmount(coins, "RUB", digits)).toBe("90071992547409.93 RUB");
  expect(debtAmount(coins, "JPY", digits)).toBe("9007199254740993 JPY");
  expect(debtAmount({ minorUnits: true, rawAmount: "5" }, "RUB", digits))
    .toBe("0.05 RUB");
});
