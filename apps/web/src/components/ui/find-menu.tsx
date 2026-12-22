/**
 * Choosing one thing from a list that finds more as the member types (Base UI
 * `combobox`): a person, a tag. Whoever uses it draws the button that opens
 * it, and says what to start with before anything is typed.
 */

import { Combobox } from "@base-ui/react/combobox";
import {
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { type ApiCall, useLatestRequest } from "../../islands/core/index.ts";
import { checkIcon, searchIcon } from "../../lib/icons.ts";
import { Icon } from "./icon.tsx";

export interface Findable {
  readonly id: string;
  readonly name: string;
}

export interface FindMenuProps<Item extends Findable> {
  /** What choosing nothing in particular is called: "Everyone", "Any tag". */
  readonly any?: string;
  readonly disabled?: boolean;
  /** What stands before a name: a portrait. */
  readonly draw?: (item: Item) => ReactNode;
  /** What the list says when there is nothing to choose from at all. */
  readonly empty?: ReactNode;
  /** Where the focus goes when it closes; the button unless told. */
  readonly finalFocus?: RefObject<HTMLElement | null>;
  /** Finds by a name; asked with "" for what to start with. */
  readonly find: (name: string) => ApiCall<readonly Item[]>;
  /** Names the field: "Find a tag". */
  readonly findLabel: string;
  /** What is being chosen: "Show people with the tag". */
  readonly label: string;
  /** "Nobody by that name." */
  readonly none: string;
  /** What stands after a name, quietly: how many carry a tag. */
  readonly note?: (item: Item) => ReactNode;
  readonly onChange: (item: Item | undefined) => void;
  /** The button; it names itself, because a list box takes no name from it. */
  readonly trigger: ReactElement<Record<string, unknown>>;
  readonly value?: Item | undefined;
}

const TYPING_MS = 160;

export function FindMenu<Item extends Findable>(props: FindMenuProps<Item>) {
  const { value } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<readonly Item[] | "failed" | undefined>();
  const request = useLatestRequest();
  const field = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const text = query.trim();

  const search = useEffectEvent(async (name: string) => {
    const answer = await request(props.find(name));
    if (answer) setFound(answer.data ?? "failed");
  });
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => void search(text), text ? TYPING_MS : 0);
    return () => clearTimeout(timer);
  }, [open, text]);

  const any: Findable | undefined = props.any === undefined
    ? undefined
    : { id: "", name: props.any };
  const items = Array.isArray(found) ? found as readonly Item[] : [];
  const said = found === "failed"
    ? "The list didn’t load. Close this and try again."
    : found && items.length === 0
    ? text ? props.none : props.empty
    : undefined;

  return (
    <Combobox.Root<Findable>
      autoHighlight
      disabled={props.disabled === true}
      filter={null}
      inputValue={query}
      isItemEqualToValue={(item, chosen) => item.id === chosen.id}
      itemToStringLabel={({ name }) => name}
      items={any && !text ? [any, ...items] : items}
      onInputValueChange={setQuery}
      onOpenChange={setOpen}
      onValueChange={(next) => {
        if (next) props.onChange(next.id ? next as Item : undefined);
      }}
      open={open}
      value={value ?? any ?? null}
    >
      <Combobox.Trigger render={props.trigger} />
      <Combobox.Portal>
        <Combobox.Positioner
          align="start"
          className="isolate z-50"
          collisionPadding={12}
          sideOffset={4}
        >
          <Combobox.Popup
            aria-label={props.label}
            className="menu find-menu"
            finalFocus={props.finalFocus}
            // A phone's keyboard would cover the list before it was read.
            initialFocus={() =>
              globalThis.matchMedia("(pointer: fine)").matches
                ? field.current
                : head.current}
          >
            <div className="search-field" ref={head} tabIndex={-1}>
              <Icon path={searchIcon} />
              <Combobox.Input
                aria-label={props.findLabel}
                maxLength={100}
                placeholder="Search"
                ref={field}
              />
            </div>
            {said
              ? <p className="small quiet px-3 py-2" role="status">{said}</p>
              : null}
            <Combobox.List className="find-menu-list">
              {(item: Findable) => (
                <Combobox.Item
                  className="menu-item"
                  key={item.id}
                  value={item}
                >
                  {item.id ? props.draw?.(item as Item) : null}
                  <span className="row-main">{item.name}</span>
                  {item.id && props.note
                    ? (
                      <span className="faint small">
                        {props.note(item as Item)}
                      </span>
                    )
                    : null}
                  <Combobox.ItemIndicator>
                    <Icon path={checkIcon} />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
