/** Small pieces that the dialogs of a person's page share. */

import { type ReactNode, useState } from "react";
import { Icon } from "@/components/ui/icon.tsx";
import { addIcon } from "../../../lib/icons.ts";

/** What a field holds, without the spaces around it. */
export function textOf(fields: FormData, name: string): string {
  return String(fields.get(name) ?? "").trim();
}

/** The named fields that say something; what was left empty is left out. */
export function filled<Name extends string>(
  fields: FormData,
  names: readonly Name[],
): { readonly [Key in Name]?: string } {
  return Object.fromEntries(
    names.map((name) => [name, textOf(fields, name)]).filter(([, text]) =>
      text
    ),
  ) as { readonly [Key in Name]?: string };
}

export interface ExtraField {
  readonly children: ReactNode;
  readonly label: string;
  /** It says something already. */
  readonly shown?: boolean;
}

/** What was asked for takes the focus, as its button had it. */
function focusFirst(field: HTMLElement | null) {
  field?.querySelector<HTMLElement>("input,textarea,select,button")?.focus();
}

/** What most people leave out: each waits behind a button until it is wanted. */
export function Extras(
  { fields }: { readonly fields: readonly ExtraField[] },
) {
  const [opened, setOpened] = useState<readonly string[]>([]);
  const isOpen = ({ label, shown }: ExtraField) =>
    shown === true || opened.includes(label);
  const waiting = fields.filter((field) => !isOpen(field));
  return (
    <>
      {fields.filter(isOpen).map(({ children, label }) => (
        <div
          className="contents"
          key={label}
          ref={label === opened.at(-1) ? focusFirst : undefined}
        >
          {children}
        </div>
      ))}
      {waiting.length > 0
        ? (
          <div className="choices">
            {waiting.map(({ label }) => (
              <button
                className="add-more"
                key={label}
                onClick={() => setOpened([...opened, label])}
                type="button"
              >
                <Icon path={addIcon} />
                {label}
              </button>
            ))}
          </div>
        )
        : null}
    </>
  );
}

/** One of them on its own. */
export function Extra(field: ExtraField) {
  return <Extras fields={[field]} />;
}

/** A yes or no beside its words. */
export function Check(
  props: {
    readonly children: ReactNode;
    readonly defaultChecked?: boolean;
    readonly name: string;
    readonly onChange?: (checked: boolean) => void;
  },
) {
  return (
    <label>
      <input
        defaultChecked={props.defaultChecked}
        name={props.name}
        onChange={(event) => props.onChange?.(event.target.checked)}
        type="checkbox"
      />
      {props.children}
    </label>
  );
}

/** A few words to choose from, any number of them, as chips. */
export function ChipChecks(
  props: {
    readonly choices: readonly { readonly id: string; readonly name: string }[];
    readonly chosen: readonly string[];
    readonly name: string;
  },
) {
  return props.choices.map(({ id, name }) => (
    <label className="chip" key={id}>
      <input
        className="sr-only"
        defaultChecked={props.chosen.includes(id)}
        name={props.name}
        type="checkbox"
        value={id}
      />
      {name}
    </label>
  ));
}
