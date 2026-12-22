/**
 * What only a person can say before a Monica export comes in: which contact
 * type an unknown one becomes, the currency of a debt that has none, the
 * gender the export lost, and the time zone its reminders follow.
 *
 * Each answer is the value of a select, kept by what it is about. Nothing is
 * guessed, except that a contact type nobody uses stays out.
 */

import type {
  commitImport,
  ImportReport,
} from "../../../../../../packages/contracts/generated/auth-client.ts";

type TypeDecisions = NonNullable<Parameters<typeof commitImport>[2]>;
type MonicaChoices = NonNullable<Parameters<typeof commitImport>[3]>;
type Debt = NonNullable<ImportReport["monicaChoices"]>["debts"][number];

export type Chosen = Readonly<Record<string, string>>;

export interface Answers {
  readonly currencies: Chosen;
  readonly genders: Chosen;
  /** What a gender that is added will be called, by the person it is for. */
  readonly genderNames: Chosen;
  readonly timezone: string;
  readonly types: Chosen;
}

export function firstAnswers(report: ImportReport, timezone: string): Answers {
  return {
    currencies: {},
    genderNames: {},
    genders: {},
    timezone,
    types: Object.fromEntries(
      (report.contactMethodTypes?.proposals ?? [])
        .filter(({ count }) => count === 0)
        .map(({ key }) => [key, "skip"]),
    ),
  };
}

function isTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Whether every question has its answer, so that the file can come in. */
export function answered(report: ImportReport, answers: Answers): boolean {
  const { contactMethodTypes, monicaChoices } = report;
  if (contactMethodTypes?.proposals.some(({ key }) => !answers.types[key])) {
    return false;
  }
  if (!monicaChoices) return true;
  return isTimezone(answers.timezone.trim()) &&
    monicaChoices.debts.every(({ sourceKey }) =>
      answers.currencies[sourceKey]
    ) &&
    monicaChoices.contacts.every(({ sourceKey }) => {
      const gender = answers.genders[sourceKey];
      return gender === "create"
        ? answers.genderNames[sourceKey]?.trim()
        : gender;
    });
}

export function typeDecisions(
  report: ImportReport,
  { types }: Answers,
): TypeDecisions {
  return (report.contactMethodTypes?.proposals ?? []).map(({ key }) => {
    const choice = types[key]!;
    return choice === "create" || choice === "skip"
      ? { action: choice, sourceKey: key }
      : { action: "map", sourceKey: key, typeId: choice };
  });
}

/** A gender's value in the select: one that is here, or one of the file's. */
export function genderValue(
  gender: { readonly id: string; readonly source: boolean },
): string {
  return `${gender.source ? "source" : "map"}:${gender.id}`;
}

export function monicaChoices(
  report: ImportReport,
  answers: Answers,
): MonicaChoices | undefined {
  const asked = report.monicaChoices;
  if (!asked) return undefined;
  return {
    currencies: asked.debts.map(({ sourceKey }) => ({
      currencyCode: answers.currencies[sourceKey]!,
      sourceKey,
    })),
    genders: asked.contacts.map(({ sourceKey }) => {
      const choice = answers.genders[sourceKey]!;
      if (choice === "unspecified") return { action: choice, sourceKey };
      if (choice === "create") {
        const name = answers.genderNames[sourceKey]!.trim();
        return { action: choice, name, sourceKey };
      }
      return {
        action: choice.startsWith("source:") ? "source" : "map",
        genderId: choice.slice(choice.indexOf(":") + 1),
        sourceKey,
      };
    }),
    timezone: answers.timezone.trim(),
  };
}

/**
 * The amount a debt comes in with: the export's own number, with the chosen
 * currency. Only a number that counts the smallest coin is moved, digit by
 * digit, because it can be too long to calculate with.
 */
export function debtAmount(
  debt: Pick<Debt, "minorUnits" | "rawAmount">,
  currency: string,
  minorDigits: Readonly<Record<string, number>>,
): string {
  if (!debt.minorUnits || !currency) return `${debt.rawAmount} ${currency}`;
  const digits = minorDigits[currency] ?? 2;
  const coins = BigInt(debt.rawAmount).toString().padStart(digits + 1, "0");
  const amount = digits === 0
    ? coins
    : `${coins.slice(0, -digits)}.${coins.slice(-digits)}`;
  return `${amount} ${currency}`;
}
