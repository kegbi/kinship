/**
 * The chosen few, and a way to add one more: people a meeting was with, the
 * feelings it left. What is chosen stands as chips that a press removes. The
 * button beside them turns into a field that finds more as the member types;
 * it stays open while there is room for another, so adding three people is
 * type, Enter, type, Enter, type, Enter.
 */

import { Autocomplete } from "@base-ui/react/autocomplete";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import {
  type ApiCall,
  takeFocus,
  useLatestRequest,
} from "../../islands/core/index.ts";
import { addIcon, closeIcon } from "../../lib/icons.ts";
import { nameInitials } from "../../lib/person-name.ts";
import type { Choice, PersonChoice } from "./contact-draft.ts";

export interface ChoicePickerProps<T extends Choice> {
  /** What the button says: "Add someone", "Feeling". */
  readonly addLabel: string;
  readonly chosen: readonly T[];
  readonly disabled?: boolean;
  readonly draw?: (choice: T) => ReactNode;
  /** Said when nothing matches what was typed. */
  readonly emptyText: string;
  readonly find: (search: string) => ApiCall<readonly T[]>;
  readonly limit: number;
  readonly onChange: (chosen: readonly T[]) => void;
}

const TYPING_MS = 160;

export function ChoicePicker<T extends Choice>(props: ChoicePickerProps<T>) {
  const { chosen, limit } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<readonly T[] | undefined>(undefined);
  const request = useLatestRequest();
  const root = useRef<HTMLDivElement>(null);
  const backToButton = useRef(false);

  const search = useEffectEvent(async (text: string) => {
    const answer = await request(props.find(text));
    if (answer) setFound(answer.data ?? []);
  });
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(
      () => void search(query.trim()),
      query ? TYPING_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [open, query]);

  // What had the focus is gone; the button to add takes it, or, when there is
  // no room for another, the last one chosen.
  useLayoutEffect(() => {
    if (open || !backToButton.current) return;
    backToButton.current = false;
    root.current?.querySelector<HTMLElement>(":scope > button:last-of-type")
      ?.focus();
  }, [chosen, open]);

  const close = (focusButton: boolean) => {
    backToButton.current = focusButton;
    setOpen(false);
    setQuery("");
    setFound(undefined);
  };
  const choose = (choice: T) => {
    const next = [...chosen, choice].slice(-limit);
    props.onChange(next);
    if (next.length >= limit) close(true);
    else setQuery("");
  };
  const taken = new Set(chosen.map(({ id }) => id));
  const offered = (found ?? []).filter(({ id }) => !taken.has(id));

  return (
    <div className="choices" ref={root}>
      {chosen.map((choice) => (
        <button
          aria-label={`Remove ${choice.name}`}
          className="chip"
          disabled={props.disabled === true}
          key={choice.id}
          onClick={() => {
            backToButton.current = true;
            props.onChange(chosen.filter(({ id }) => id !== choice.id));
          }}
          type="button"
        >
          {props.draw?.(choice)}
          <span className="choice-name">{choice.name}</span>
          <Icon className="choice-remove" path={closeIcon} />
        </button>
      ))}
      {open
        ? (
          <Autocomplete.Root
            autoHighlight="always"
            itemToStringValue={(choice: T) => choice.name}
            items={offered}
            mode="none"
            onOpenChange={(_next, { reason }) => {
              if (reason === "focus-out" || reason === "outside-press") {
                close(false);
              }
            }}
            onValueChange={(value, details) => {
              if (details.reason !== "item-press") setQuery(value);
            }}
            open
            value={query}
          >
            <Autocomplete.Input
              aria-label={props.addLabel}
              className="choice-field"
              maxLength={100}
              onKeyDown={(event) => {
                // Escape leaves this field, not the dialog around it, and
                // Enter picks a name here; it never saves the form.
                if (event.key === "Escape") {
                  event.stopPropagation();
                  event.preventBaseUIHandler();
                  close(true);
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (offered.length === 0) event.preventBaseUIHandler();
                }
                if (event.key === "Tab") {
                  // The field goes, and the key leads on from what is there.
                  event.preventBaseUIHandler();
                  flushSync(() => close(true));
                }
              }}
              placeholder="Search"
              ref={takeFocus}
            />
            <Autocomplete.Portal>
              <Autocomplete.Positioner
                align="start"
                className="z-50"
                collisionPadding={12}
                sideOffset={4}
              >
                <Autocomplete.Popup className="menu choice-list">
                  {found && offered.length === 0
                    ? (
                      <p className="small quiet px-3 py-2">
                        {query.trim()
                          ? props.emptyText
                          : "Nothing more to choose."}
                      </p>
                    )
                    : null}
                  <Autocomplete.List>
                    {(choice: T) => (
                      <Autocomplete.Item
                        className="menu-item"
                        key={choice.id}
                        onClick={() => choose(choice)}
                        value={choice}
                      >
                        {props.draw?.(choice)}
                        <span>{choice.name}</span>
                      </Autocomplete.Item>
                    )}
                  </Autocomplete.List>
                </Autocomplete.Popup>
              </Autocomplete.Positioner>
            </Autocomplete.Portal>
          </Autocomplete.Root>
        )
        : chosen.length < limit
        ? (
          <button
            className="add-more"
            disabled={props.disabled === true}
            onClick={() => setOpen(true)}
            type="button"
          >
            <Icon path={addIcon} />
            {props.addLabel}
          </button>
        )
        : null}
    </div>
  );
}

/** How a person stands in a chip or a list. */
export function drawPerson(person: PersonChoice): ReactNode {
  return (
    <Avatar
      avatar={person.avatar}
      initials={nameInitials(person.name)}
      size="xs"
    />
  );
}
