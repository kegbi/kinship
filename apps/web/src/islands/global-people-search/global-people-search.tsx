/**
 * The global search and command palette (GAP-027, GAP-048).
 *
 * The header draws a search field and, on a phone, a search icon.
 * Typing, an arrow key or Enter in the field, the button, Ctrl/Cmd+K, or `/`
 * opens the palette: a modal dialog holding the same field, the list of
 * matches, and a polite status line. The field is one component rendered in
 * one place at a time, in the header while the palette is closed and in the
 * dialog while it is open, so it keeps its id, its value, and the focus the
 * reader gave it.
 *
 * What the list shows is `search.ts`'s work: recent people for an empty
 * query, the member's commands after `>`, and otherwise everything a search
 * found, each kind under its own heading. cmdk's one list moves the active
 * option across every group. Every remote answer is one search request
 * (FEQ-05): the recent people are the answer to a blank query, kept for the
 * rest of the document, because the list changes only when the member opens a
 * person, which is another document. One request slot answers the latest
 * query: a newer one aborts the one before on the wire, so a late answer never
 * replaces a newer one and the server stops working on it. The field is bound
 * before the session and preferences load (REL-039): the palette opens at once
 * and fills in when they arrive.
 */

import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { searchWorkspace } from "../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import {
  addIcon,
  bookIcon,
  chevronRightIcon,
  closeIcon,
  coffeeIcon,
  noteIcon,
  searchIcon,
  tasksIcon,
} from "../../lib/icons.ts";
import type { PersonNameOrder } from "../../lib/person-name.ts";
import { resolveWorkspaceSession } from "../../lib/workspace-context.ts";
import type { AddForm } from "../../features/add/openers.ts";
import { settle, useDocumentEvent } from "../core/index.ts";
import {
  answerRows,
  commandAnswer,
  commandIndex,
  type EntityKind,
  initials,
  type MatchRanges,
  type PaletteAnswer,
  type PaletteCommand,
  type PaletteRow,
  recentAnswer,
  searchAnswer,
  UNAVAILABLE_ANSWER,
} from "./search.ts";
import { searchShortcut } from "./shortcuts.ts";

/** How long the field stays still before its query is searched (FEQ-05). */
export const SEARCH_DEBOUNCE_MS = 300;
/** The results each group of a search answers, and the recent people shown. */
export const SEARCH_GROUP_LIMIT = 8;
const DIALOG_ID = "global-people-search-dialog";
const INPUT_ID = "global-people-search-input";
const RESULTS_ID = "global-people-search-results";
const LABEL = "Search";

interface SearchContext {
  readonly commands: readonly PaletteCommand[];
  readonly nameOrder: PersonNameOrder;
  /** The member's contact sort preference, as the directory reads it. */
  readonly peopleSort: "family-name" | "given-name";
  readonly workspaceId: string;
}

type ContextState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly context: SearchContext }
  | { readonly status: "unavailable" };

/** One query the palette is answering. */
interface Request {
  readonly context: SearchContext;
  readonly query: string;
}

/**
 * Who opened the palette, and so takes the focus back when it closes: an
 * element, or the island's own header field or Search button.
 */
type Opener = HTMLElement | "button" | "field" | undefined;

export interface GlobalPeopleSearchProps {
  /** Whether the header field had the focus before the island mounted. */
  readonly initialFocus: boolean;
  /**
   * Who pressed Ctrl+K before the island mounted (FER-01): the palette opens
   * at once and hands the focus back to them — to the island's own field or
   * button for the static one it replaced (APR-008) — or to no one for `null`.
   */
  readonly initialOpener?: HTMLElement | "button" | "field" | null | undefined;
  /** What was typed into the header field before the island mounted. */
  readonly initialQuery: string;
  readonly navigate: (path: string) => void;
}

/**
 * The answer to `query`: the member's recent people for a blank one, and
 * otherwise the workspace search. Either is one request, which `signal`
 * cancels when a newer query supersedes it.
 */
async function remoteAnswer(
  { commands, nameOrder, peopleSort, workspaceId }: SearchContext,
  query: string,
  signal: AbortSignal,
): Promise<PaletteAnswer> {
  const result = await settle(
    () =>
      searchWorkspace(
        { limit: SEARCH_GROUP_LIMIT, query, sort: peopleSort },
        workspaceId,
        signal,
      ),
    signal,
  );
  if (result.status !== "ready") return UNAVAILABLE_ANSWER;
  return query
    ? searchAnswer(result.data!, commands, nameOrder, query)
    : recentAnswer(result.data!, commands, nameOrder);
}

/** Opens an Add dialog as a press on the header's own button for it would. */
function pressAdd(form: AddForm): void {
  document.querySelector<HTMLButtonElement>(`#add-menu [data-add="${form}"]`)
    ?.click();
}

/** What a row that is not a person shows where a person has a portrait. */
const GLYPH = "grid size-9 place-items-center text-muted-foreground";

const ENTITY_ICONS: Readonly<Record<EntityKind, string>> = {
  activity: coffeeIcon,
  "journal-post": bookIcon,
  note: noteIcon,
  task: tasksIcon,
};

/**
 * The part of a row the query matched: the marker stroke behind the letters,
 * without padding, so marking never moves the text it marks.
 */
const MATCH = "bg-(--mark) text-inherit";

/** `text` with each of `matches` drawn as a `<mark>`. */
function Marked(
  props: {
    readonly matches?: MatchRanges | undefined;
    readonly text: string;
  },
) {
  const { matches = [], text } = props;
  if (matches.length === 0) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const { end, start } of matches) {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark className={MATCH} key={start}>{text.slice(start, end)}</mark>,
    );
    at = end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

function PaletteOption(
  props: {
    readonly onSelect: (row: PaletteRow) => void;
    readonly row: PaletteRow;
  },
) {
  const { row } = props;
  if (row.kind === "entity") {
    return (
      <CommandItem onSelect={() => props.onSelect(row)} value={row.key}>
        <span className={GLYPH}>
          <Icon path={ENTITY_ICONS[row.entity]} />
        </span>
        <span className="grid min-w-0 wrap-anywhere">
          <span>
            <strong>
              <Marked matches={row.labelMatches} text={row.label} />
            </strong>
            {row.person
              ? (
                <span className="ml-2 text-muted-foreground">
                  {row.person}
                </span>
              )
              : null}
          </span>
          {row.snippet
            ? (
              <span className="small quiet line-clamp-2">
                <Marked matches={row.snippetMatches} text={row.snippet} />
              </span>
            )
            : null}
        </span>
        {row.archived ? <span className="tag">Archived</span> : null}
      </CommandItem>
    );
  }
  return (
    <CommandItem onSelect={() => props.onSelect(row)} value={row.key}>
      {row.kind === "person"
        ? <Avatar avatar={row.avatar} initials={initials(row.label)} />
        : (
          <span className={GLYPH}>
            <Icon
              path={row.kind === "add" || row.add ? addIcon : chevronRightIcon}
            />
          </span>
        )}
      <strong className="min-w-0 wrap-anywhere">
        {row.kind === "add"
          ? row.label
          : <Marked matches={row.labelMatches} text={row.label} />}
      </strong>
      {row.kind === "person" && row.archived
        ? <span className="tag">Archived</span>
        : null}
    </CommandItem>
  );
}

export function GlobalPeopleSearch(props: GlobalPeopleSearchProps) {
  const { navigate } = props;
  const opensAtOnce = props.initialOpener !== undefined ||
    (props.initialFocus && props.initialQuery !== "");
  const [open, setOpen] = useState(opensAtOnce);
  const [query, setQuery] = useState(props.initialQuery);
  const [contextState, setContextState] = useState<ContextState>({
    status: "loading",
  });
  const fieldRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const paletteFieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const opener = useRef<Opener>(
    props.initialOpener !== undefined
      ? props.initialOpener ?? undefined
      : opensAtOnce
      ? "field"
      : undefined,
  );
  /** The Add dialog that opens once the palette has gone. */
  const handingOff = useRef<AddForm | undefined>(undefined);
  const unavailable = contextState.status === "unavailable";

  const openPalette = useCallback((by: Opener) => {
    if (unavailable) return;
    if (open) {
      paletteFieldRef.current?.focus();
      return;
    }
    opener.current = by;
    setOpen(true);
  }, [open, unavailable]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  // The session, with its preferences, loads once, after every handler is
  // bound.
  useEffect(() => {
    let live = true;
    void (async () => {
      const session = await resolveWorkspaceSession();
      if (session.status !== "ready") {
        if (live) setContextState({ status: "unavailable" });
        return;
      }
      const workspaceId = session.session.workspace.id;
      const preferences = session.session.preferences;
      if (!live) return;
      setContextState({
        context: {
          commands: commandIndex(session.session.member.role),
          nameOrder: preferences?.contactNameOrder ?? "given_family_nickname",
          peopleSort: preferences?.contactSortOrder === "family_name_asc"
            ? "family-name"
            : "given-name",
          workspaceId,
        },
        status: "ready",
      });
    })();
    return () => {
      live = false;
    };
  }, []);

  // A palette opened early closes when the session turns out unavailable.
  if (unavailable && open) close();

  useLayoutEffect(() => {
    if (props.initialFocus && !opensAtOnce) fieldRef.current?.focus();
    // Only the first render replays what happened before the island mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The field moves into the dialog in the same commit that opens it.
  useLayoutEffect(() => {
    if (open) paletteFieldRef.current?.focus();
  }, [open]);

  useDocumentEvent<KeyboardEvent>("keydown", (event) => {
    const shortcut = searchShortcut(event);
    if (!shortcut) return;
    event.preventDefault();
    if (shortcut === "focus-field") {
      fieldRef.current?.focus();
      return;
    }
    const active = document.activeElement;
    openPalette(
      active instanceof HTMLElement && active !== document.body
        ? active
        : undefined,
    );
  });

  const context = contextState.status === "ready"
    ? contextState.context
    : undefined;
  const trimmed = query.trim();
  const request = useMemo<Request | undefined>(
    () => open && context ? { context, query: trimmed } : undefined,
    [context, open, trimmed],
  );
  const commandsAnswer = useMemo(
    () =>
      request?.query.startsWith(">")
        ? commandAnswer(request.context.commands, request.query.slice(1).trim())
        : undefined,
    [request],
  );
  const [remote, setRemote] = useState<
    { readonly answer: PaletteAnswer; readonly request: Request }
  >();
  // The recent people, once answered, serve every later blank query of the
  // document without another request.
  const [recent, setRecent] = useState<
    { readonly answer: PaletteAnswer; readonly context: SearchContext }
  >();
  const keptRecent = request && !request.query &&
      recent?.context === request.context
    ? recent.answer
    : undefined;
  useEffect(() => {
    if (!request || request.query.startsWith(">") || keptRecent) return;
    const controller = new AbortController();
    const load = async () => {
      const answer = await remoteAnswer(
        request.context,
        request.query,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setRemote({ answer, request });
      if (!request.query && answer !== UNAVAILABLE_ANSWER) {
        setRecent({ answer, context: request.context });
      }
    };
    const timer = request.query
      ? setTimeout(() => void load(), SEARCH_DEBOUNCE_MS)
      : undefined;
    if (!timer) void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [keptRecent, request]);
  const answer = useMemo<PaletteAnswer>(
    () =>
      commandsAnswer ?? keptRecent ??
        (remote && remote.request === request ? remote.answer : {
          groups: [],
          status: request?.query ? "Searching" : "",
        }),
    [commandsAnswer, keptRecent, remote, request],
  );
  const rows = useMemo(() => answerRows(answer), [answer]);

  // The first option is active whenever the options change.
  const [picked, setPicked] = useState<
    { readonly rows: readonly PaletteRow[]; readonly value: string }
  >();
  const active = picked && picked.rows === rows
    ? picked.value
    : rows[0]?.key ?? "";

  // The field names the listbox and its active option; cmdk generates both
  // ids, so they are read once the list has drawn.
  useLayoutEffect(() => {
    const field = paletteFieldRef.current;
    const list = listRef.current;
    if (!field || !list) return;
    field.setAttribute("aria-controls", list.id);
    const option = [...list.querySelectorAll<HTMLElement>("[cmdk-item]")]
      .find((item) => item.dataset.value === active);
    if (option) field.setAttribute("aria-activedescendant", option.id);
    else field.removeAttribute("aria-activedescendant");
  });

  const activate = (row: PaletteRow) => {
    if (row.kind === "command" && row.add && row.add !== "person") {
      handingOff.current = row.add;
      close();
      return;
    }
    if (row.path) {
      close();
      navigate(row.path);
    }
  };

  const onFieldKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
      event.preventDefault();
      openPalette("field");
    }
  };

  const field = (inPalette: boolean) => (
    <span className="search-field">
      <Icon path={searchIcon} />
      <input
        aria-autocomplete={inPalette ? "list" : undefined}
        // The closed field controls the palette; the open one, its results
        // (the listbox inside, once cmdk has drawn it and named it).
        aria-controls={inPalette ? RESULTS_ID : DIALOG_ID}
        aria-expanded={inPalette}
        aria-label={LABEL}
        autoComplete="off"
        id={INPUT_ID}
        maxLength={200}
        onChange={(event) => {
          setQuery(event.target.value);
          if (!inPalette) openPalette("field");
        }}
        onKeyDown={inPalette ? undefined : onFieldKeyDown}
        placeholder={inPalette ? "People, notes, tasks and entries" : LABEL}
        ref={inPalette ? paletteFieldRef : fieldRef}
        role="combobox"
        type="search"
        value={query}
      />
      {inPalette ? null : <kbd aria-hidden="true">Ctrl K</kbd>}
    </span>
  );
  return (
    <>
      {open ? null : field(false)}
      <button
        aria-controls={DIALOG_ID}
        aria-expanded={open}
        aria-label={LABEL}
        className="header-icon global-people-search-open"
        data-global-people-search-open=""
        onClick={(event) => openPalette(event.currentTarget)}
        ref={buttonRef}
        type="button"
      >
        <Icon path={searchIcon} />
      </button>
      <Dialog
        onOpenChange={(next) => {
          if (!next) close();
        }}
        onOpenChangeComplete={(isOpen) => {
          const form = handingOff.current;
          if (isOpen || !form) return;
          handingOff.current = undefined;
          pressAdd(form);
        }}
        open={open}
      >
        <DialogContent
          className="palette"
          finalFocus={() => {
            if (handingOff.current) return false;
            const by = opener.current;
            opener.current = undefined;
            if (by === "field") return fieldRef.current ?? false;
            if (by === "button") return buttonRef.current ?? false;
            return by?.isConnected ? by : false;
          }}
          id={DIALOG_ID}
          initialFocus={paletteFieldRef}
          keepMounted
        >
          {open
            ? (
              <>
                <DialogTitle className="sr-only">{LABEL}</DialogTitle>
                <Command
                  loop
                  onValueChange={(value) => setPicked({ rows, value })}
                  shouldFilter={false}
                  value={active}
                  vimBindings={false}
                >
                  <div className="palette-top">
                    {field(true)}
                    <DialogClose
                      aria-label="Close search"
                      className={buttonVariants({
                        size: "icon",
                        variant: "ghost",
                      })}
                    >
                      <Icon path={closeIcon} />
                    </DialogClose>
                  </div>
                  {answer.said
                    ? <p className="palette-said">{answer.said}</p>
                    : null}
                  <div id={RESULTS_ID}>
                    <CommandList label="Results" ref={listRef}>
                      {answer.groups.map((group) => {
                        const options = group.rows.map((row) => (
                          <PaletteOption
                            key={row.key}
                            onSelect={activate}
                            row={row}
                          />
                        ));
                        return group.heading
                          ? (
                            <CommandGroup
                              heading={group.heading}
                              key={group.id}
                            >
                              {options}
                            </CommandGroup>
                          )
                          : <Fragment key={group.id}>{options}</Fragment>;
                      })}
                    </CommandList>
                  </div>
                </Command>
                <p aria-live="polite" className="sr-only" role="status">
                  {answer.status}
                </p>
              </>
            )
            : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
