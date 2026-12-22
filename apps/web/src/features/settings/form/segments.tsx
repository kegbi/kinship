/** A question with a few short answers, side by side. */

import type { InputHTMLAttributes } from "react";

export function Segments<T extends string>(
  props: {
    readonly hint?: string;
    readonly id: string;
    /** What each answer's radio button carries besides its value. */
    readonly input: (value: T) => InputHTMLAttributes<HTMLInputElement>;
    readonly label: string;
    readonly options: readonly (readonly [T, string])[];
  },
) {
  const hint = props.hint ? `${props.id}-hint` : undefined;
  return (
    <fieldset
      aria-describedby={hint}
      className="settings-field"
      id={props.id}
    >
      <legend>{props.label}</legend>
      <div className="segments">
        {props.options.map(([value, words]) => (
          <label key={value}>
            <input
              className="sr-only"
              type="radio"
              value={value}
              {...props.input(value)}
            />
            {words}
          </label>
        ))}
      </div>
      {props.hint ? <p className="hint" id={hint}>{props.hint}</p> : null}
    </fieldset>
  );
}
