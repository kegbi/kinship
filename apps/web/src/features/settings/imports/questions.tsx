/** The questions of `questions.ts`, each asked only when the file raises it. */

import { type ReactNode, useId } from "react";
import type { ImportReport } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { TimezoneSelect } from "@/components/ui/timezone-select.tsx";
import {
  type Answers,
  type Chosen,
  debtAmount,
  genderValue,
} from "./questions.ts";

interface Option {
  readonly label: string;
  readonly value: string;
}

/** One thing to decide about, and what can be decided. */
interface Row {
  readonly key: string;
  readonly note?: string;
  readonly options: readonly Option[];
  readonly title: string;
}

/** A line per thing with its select, and one select that answers for all. */
function Choices(
  props: {
    /** What an answer means. */
    readonly children: ReactNode;
    readonly chosen: Chosen;
    /** What can be said of all of them at once. */
    readonly forAll: readonly Option[];
    /** What an answer asks for in turn, under its line. */
    readonly more?: (row: Row) => ReactNode;
    readonly onChoose: (chosen: Chosen) => void;
    readonly rows: readonly Row[];
    readonly title: string;
  },
) {
  const id = useId();
  const { chosen, onChoose, rows } = props;
  if (rows.length === 0) return null;
  const answers = new Set(rows.map(({ key }) => chosen[key] ?? ""));
  const common = answers.size === 1 ? [...answers][0]! : "";
  const forAll = props.forAll.filter(({ value }) =>
    rows.some(({ options }) => options.some((option) => option.value === value))
  );
  const chooseForAll = (value: string) =>
    onChoose({
      ...chosen,
      ...Object.fromEntries(
        rows.filter(({ options }) =>
          options.some((option) => option.value === value)
        ).map(({ key }) => [key, value]),
      ),
    });
  return (
    <fieldset className="section">
      <legend>{props.title}</legend>
      <p className="hint mb-3">{props.children}</p>
      <ul className="rows import-rows">
        {rows.length === 1 ? null : (
          <li>
            <label className="row-main" htmlFor={`${id}-all`}>
              All of them
            </label>
            <select
              id={`${id}-all`}
              onChange={(event) => chooseForAll(event.currentTarget.value)}
              value={forAll.some(({ value }) => value === common) ? common : ""}
            >
              <option disabled value="">
                {answers.has("") ? "Choose…" : "Different ones"}
              </option>
              <Options of={forAll} />
            </select>
          </li>
        )}
        {rows.map((row, index) => (
          <li key={row.key}>
            <div className="row-main">
              <p className="row-title" id={`${id}-${index}`}>{row.title}</p>
              {row.note
                ? (
                  <p className="row-note" id={`${id}-${index}-note`}>
                    {row.note}
                  </p>
                )
                : null}
              {props.more?.(row)}
            </div>
            <select
              aria-describedby={row.note ? `${id}-${index}-note` : undefined}
              aria-labelledby={`${id}-${index}`}
              onChange={(event) =>
                onChoose({ ...chosen, [row.key]: event.currentTarget.value })}
              value={chosen[row.key] ?? ""}
            >
              <option disabled value="">Choose…</option>
              <Options of={row.options} />
            </select>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function Options(props: { readonly of: readonly Option[] }) {
  return props.of.map(({ label, value }) => (
    <option key={value} value={value}>{label}</option>
  ));
}

const ADD = { label: "Add it", value: "create" };
const LEAVE_OUT = { label: "Leave out", value: "skip" };
const NOT_SET = { label: "Not set", value: "unspecified" };

export function Questions(
  props: {
    readonly answers: Answers;
    readonly onAnswer: (answers: Answers) => void;
    readonly report: ImportReport;
  },
) {
  const id = useId();
  const { answers, onAnswer } = props;
  const { contactMethodTypes, monicaChoices } = props.report;
  const existing = (contactMethodTypes?.existingTypes ?? []).map((type) => ({
    label: `Use ${type.name}`,
    value: type.id,
  }));
  const genders = [
    ...(monicaChoices?.genders ?? []).map((gender) => ({
      label: gender.source ? `${gender.name} (from the file)` : gender.name,
      value: genderValue(gender),
    })),
    NOT_SET,
  ];
  const currencies = (monicaChoices?.currencies ?? []).map((code) => ({
    label: code,
    value: code,
  }));
  return (
    <>
      <Choices
        chosen={answers.types}
        forAll={[ADD, LEAVE_OUT]}
        onChoose={(types) => onAnswer({ ...answers, types })}
        rows={(contactMethodTypes?.proposals ?? []).map((type) => ({
          key: type.key,
          note: [
            type.count === 0
              ? "Nobody in the file has one"
              : type.count === 1
              ? "1 entry"
              : `${type.count} entries`,
            ...(type.canCreate
              ? []
              : ["a contact type of this name is here, but hidden"]),
          ].join(" · "),
          options: [...(type.canCreate ? [ADD] : []), ...existing, LEAVE_OUT],
          title: type.name,
        }))}
        title="Contact types that aren’t here yet"
      >
        What you add is also offered from then on, under Lists and labels.
      </Choices>
      <Choices
        chosen={answers.currencies}
        forAll={currencies}
        onChoose={(chosen) => onAnswer({ ...answers, currencies: chosen })}
        rows={(monicaChoices?.debts ?? []).map((debt) => ({
          key: debt.sourceKey,
          note: [
            `${debt.direction === "i_owe" ? "You owe" : "They owe you"} ${
              debtAmount(
                debt,
                answers.currencies[debt.sourceKey] ?? "",
                monicaChoices!.currencyMinorUnits,
              )
            }`.trim(),
            ...(debt.reason ? [debt.reason] : []),
          ].join(" · "),
          options: currencies,
          title: debt.contactName,
        }))}
        title="Debts without a currency"
      >
        The amounts stay the numbers they are; nothing is converted.
      </Choices>
      <Choices
        chosen={answers.genders}
        forAll={genders}
        more={({ key, title }) =>
          answers.genders[key] === "create"
            ? (
              <input
                aria-label={`New gender for ${title}`}
                className="mt-2"
                maxLength={100}
                onChange={(event) =>
                  onAnswer({
                    ...answers,
                    genderNames: {
                      ...answers.genderNames,
                      [key]: event.currentTarget.value,
                    },
                  })}
                placeholder="What it is called"
                value={answers.genderNames[key] ?? ""}
              />
            )
            : null}
        onChoose={(chosen) => onAnswer({ ...answers, genders: chosen })}
        rows={(monicaChoices?.contacts ?? []).map((contact) => ({
          key: contact.sourceKey,
          options: [...genders, { label: "Add one…", value: "create" }],
          title: contact.contactName,
        }))}
        title="Genders the export lost"
      >
        The file says these people have a gender, but not which one.
      </Choices>
      {monicaChoices
        ? (
          <div className="settings-field section max-w-sm">
            <label htmlFor={`${id}-zone`}>Your time zone</label>
            <TimezoneSelect
              aria-describedby={`${id}-zone-hint`}
              id={`${id}-zone`}
              onValueChange={(timezone) => onAnswer({ ...answers, timezone })}
              value={answers.timezone}
            />
            <p className="hint" id={`${id}-zone-hint`}>
              The reminders in the file follow it, and so does everything else
              you see here.
            </p>
          </div>
        )
        : null}
    </>
  );
}
