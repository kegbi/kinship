/**
 * Text to take along to another app: a button that copies it, a field that
 * holds it, and the block a secret is shown in the one time it is shown.
 */

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";

/** How long the button says that it worked. */
const SAID_MS = 2500;

export function CopyButton(
  props: {
    readonly filled?: boolean;
    readonly text: string;
    /** What is copied, for who only hears the button: "the address". */
    readonly what: string;
  },
) {
  const [answer, setAnswer] = useState<"" | "copied" | "refused">("");
  useEffect(() => {
    if (answer !== "copied") return;
    const timer = setTimeout(() => setAnswer(""), SAID_MS);
    return () => clearTimeout(timer);
  }, [answer]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.text);
      setAnswer("copied");
    } catch {
      setAnswer("refused");
    }
  };
  return (
    <>
      <Button
        onClick={() => void copy()}
        variant={props.filled ? "default" : "outline"}
      >
        {answer === "copied" ? "Copied" : "Copy"}
        <span className="sr-only">{` ${props.what}`}</span>
      </Button>
      <span
        className={answer === "refused" ? "field-problem" : "sr-only"}
        role="status"
      >
        {answer === "refused"
          ? "Your browser didn’t allow it. Select the text and copy it."
          : answer === "copied"
          ? "Copied"
          : ""}
      </span>
    </>
  );
}

/** A line of text, all of it selected as soon as it has the focus. */
export function CopyField(
  props: {
    readonly label: string;
    /** It has just appeared to be copied: it takes the focus. */
    readonly urgent?: boolean;
    readonly value: string;
    readonly what: string;
  },
) {
  const field = useRef<HTMLInputElement>(null);
  const { urgent = false, value } = props;
  useEffect(() => {
    if (urgent) field.current?.focus();
  }, [urgent, value]);
  return (
    <div className="copy-field">
      <input
        aria-label={props.label}
        onFocus={({ currentTarget }) => {
          currentTarget.select();
          // A long line is recognised by its beginning.
          requestAnimationFrame(() => {
            currentTarget.scrollLeft = 0;
          });
        }}
        readOnly
        ref={field}
        value={value}
      />
      <CopyButton filled={urgent} text={value} what={props.what} />
    </div>
  );
}

/** A secret, until it is put away; nobody can show it again after that. */
export function ShownOnce(
  props: {
    /** What it is good for, and why nobody else should have it. */
    readonly children: ReactNode;
    readonly label: string;
    readonly onDone: () => void;
    readonly title: string;
    readonly value: string;
    readonly what: string;
  },
) {
  const id = useId();
  return (
    <div aria-labelledby={id} className="shown-once" role="group">
      <div>
        <p className="row-title" id={id}>{props.title}</p>
        <p className="row-note">{props.children}</p>
      </div>
      <CopyField
        label={props.label}
        urgent
        value={props.value}
        what={props.what}
      />
      <div className="form-actions">
        <Button onClick={props.onDone} variant="outline">I’ve saved it</Button>
      </div>
    </div>
  );
}
