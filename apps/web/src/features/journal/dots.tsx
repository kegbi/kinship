/** How a day was, as five dots: shown beside its date, or asked for. */

import { useId, useRef } from "react";
import { Icon } from "@/components/ui/icon.tsx";
import { closeIcon } from "../../lib/icons.ts";

const RATINGS = [
  [1, "Very difficult"],
  [2, "Difficult"],
  [3, "All right"],
  [4, "Good"],
  [5, "Excellent"],
] as const;

const nameOf = (rating: number) => RATINGS[rating - 1]?.[1];

export function Dots({ rating }: { readonly rating: number }) {
  return (
    <span
      aria-label={`${nameOf(rating)}, ${rating} of 5`}
      className="dots"
      role="img"
      title={nameOf(rating)}
    >
      {RATINGS.map(([value]) => (
        <i data-on={value <= rating || undefined} key={value} />
      ))}
    </span>
  );
}

export function DotsField(
  props: {
    readonly disabled: boolean;
    readonly onChange: (rating: number | undefined) => void;
    /** Whether an answer can be taken back; not when a remark goes with it. */
    readonly optional?: boolean;
    readonly value: number | undefined;
  },
) {
  const { onChange, value = 0 } = props;
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  return (
    <div aria-labelledby={id} className="dots-field" role="radiogroup">
      <span id={id}>How was it?</span>
      <span className="dots">
        {RATINGS.map(([rating, name]) => (
          <input
            aria-label={name}
            checked={rating === value}
            data-on={rating <= value || undefined}
            disabled={props.disabled}
            key={rating}
            name={id}
            onChange={() => onChange(rating)}
            ref={rating === 1 ? first : undefined}
            title={name}
            type="radio"
          />
        ))}
      </span>
      {value > 0 ? <span aria-hidden="true">{nameOf(value)}</span> : null}
      {value > 0 && props.optional
        ? (
          <button
            aria-label="Take the rating back"
            className="add-more"
            disabled={props.disabled}
            onClick={() => {
              onChange(undefined);
              // This button goes with the answer, and the focus with it.
              first.current?.focus();
            }}
            type="button"
          >
            <Icon path={closeIcon} />
          </button>
        )
        : null}
    </div>
  );
}
