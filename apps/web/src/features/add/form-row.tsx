/** A labelled line of a form whose controls are chips rather than one field. */

import { type ReactNode, useId } from "react";

export function FormRow(
  props: { readonly children: ReactNode; readonly label: string },
) {
  const id = useId();
  return (
    <div aria-labelledby={id} className="form-row" role="group">
      <span id={id}>{props.label}</span>
      <div className="choices">{props.children}</div>
    </div>
  );
}

/** One of a few answers; the chosen one is filled. */
export function ChoiceChip(
  props: {
    readonly children: ReactNode;
    readonly disabled?: boolean;
    readonly on: boolean;
    readonly onChoose: () => void;
  },
) {
  return (
    <button
      aria-pressed={props.on}
      className="chip"
      disabled={props.disabled === true}
      onClick={props.onChoose}
      type="button"
    >
      {props.children}
    </button>
  );
}
