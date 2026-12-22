/**
 * A language, chosen by its name, and under it how a date reads in it, because
 * that is what choosing one changes.
 */

import { useState } from "react";
import { clockTime, formatDay } from "../../../lib/when.ts";
import { languageChoices } from "../shared/language.ts";
import { Field, noted } from "./settings-form.tsx";

function example(tag: string): string {
  const date = formatDay("2026-12-21", tag, { dateStyle: "long" });
  const time = clockTime("2026-12-21T17:05Z", {
    effectiveTimezone: "UTC",
    locale: tag,
  });
  return `${date}, ${time}`;
}

export function LanguageField(
  props: {
    readonly error: string | undefined;
    readonly id: string;
    readonly name: string;
    readonly value: string;
  },
) {
  const [tag, setTag] = useState(props.value);
  return (
    <Field
      error={props.error}
      hint={example(tag)}
      id={props.id}
      label="Language"
    >
      <select
        defaultValue={props.value}
        name={props.name}
        onChange={(event) => setTag(event.currentTarget.value)}
        {...noted(props.id)}
      >
        {languageChoices(props.value).map(({ name, tag: offered }) => (
          <option key={offered} value={offered}>{name}</option>
        ))}
      </select>
    </Field>
  );
}
