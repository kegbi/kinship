/** Over the list: finding by name, whom to show, and in which order. */

import { useEffect, useEffectEvent, useState } from "react";
import {
  listPeopleTagOptions,
  type PeopleDirectoryLifecycle,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { Findable } from "@/components/ui/find-menu.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { OnDemandMenu } from "@/components/ui/on-demand-menu.tsx";
import { settle } from "../../../islands/core/index.ts";
import { chevronDownIcon, searchIcon } from "../../../lib/icons.ts";
import { type ListQuery, SORTS } from "./people-list.ts";

const loadTagMenu = async () => (await import("./bar-menus.tsx")).TagMenu;
const loadSortMenu = async () => (await import("./bar-menus.tsx")).SortMenu;

/** The chosen tag: remembered when it was chosen, else asked for by its id. */
function useTag(tagId: string, workspaceId: string) {
  const [tag, setTag] = useState<Findable | undefined>();
  const known = tag?.id === tagId ? tag : undefined;
  const ask = useEffectEvent(() => {
    if (!tagId || known) return;
    void settle(() =>
      listPeopleTagOptions({ selectedTagId: tagId }, workspaceId)
    ).then(({ data }) => {
      if (data?.selected) setTag(data.selected);
    });
  });
  useEffect(() => ask(), [tagId]);
  return [known, setTag] as const;
}

const TYPING_MS = 200;

export function PeopleBar(
  { lifecycle, onQuery, query, reachOutCount, workspaceId }: {
    readonly lifecycle: PeopleDirectoryLifecycle;
    readonly onQuery: (query: ListQuery) => void;
    readonly query: ListQuery;
    readonly reachOutCount: number;
    readonly workspaceId: string;
  },
) {
  const [text, setText] = useState(query.search);
  const [tag, setTag] = useTag(query.tagId, workspaceId);
  const search = text.trim();
  const find = useEffectEvent(() => {
    if (search !== query.search) onQuery({ ...query, search });
  });
  useEffect(() => {
    const timer = setTimeout(() => find(), TYPING_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const { reachOut, starred, tagId } = query;
  const chip = (words: string, pressed: boolean, next: Partial<ListQuery>) => (
    <button
      aria-pressed={pressed}
      className="chip"
      onClick={() => onQuery({ ...query, ...next })}
      type="button"
    >
      {words}
    </button>
  );
  return (
    <div className="people-bar">
      <div className="search-field" role="search">
        <Icon path={searchIcon} />
        <input
          aria-label="Find by name"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={100}
          onChange={(event) => setText(event.target.value)}
          placeholder="Find by name"
          type="search"
          value={text}
        />
      </div>
      <div
        className="people-chips"
        // A browser leaves the last chip half behind the edge of a phone.
        onFocus={(event) =>
          event.target.scrollIntoView({ block: "nearest", inline: "nearest" })}
      >
        {lifecycle === "active"
          ? (
            <>
              {chip("Everyone", !reachOut && !starred && !tagId, {
                reachOut: false,
                starred: false,
                tagId: "",
              })}
              {chip("Starred", starred, { starred: !starred })}
              <button
                aria-pressed={reachOut}
                className="chip"
                onClick={() => onQuery({ ...query, reachOut: !reachOut })}
                type="button"
              >
                Time to reach out{" "}
                {reachOutCount > 0 ? <b>{reachOutCount}</b> : null}
              </button>
            </>
          )
          : null}
        <OnDemandMenu
          aria-label={tagId ? `Tag: ${tag?.name ?? "chosen"}` : "Tag"}
          className="chip"
          data-on={tagId ? "" : undefined}
          load={loadTagMenu}
          menu={{
            lifecycle,
            onChange: (chosen) => {
              setTag(chosen);
              onQuery({ ...query, tagId: chosen?.id ?? "" });
            },
            value: tag,
            workspaceId,
          }}
          opens="list"
        >
          <span className="people-chip-name">{tag?.name ?? "Tag"}</span>
          <Icon path={chevronDownIcon} />
        </OnDemandMenu>
        <OnDemandMenu
          className="add-more people-sort"
          load={loadSortMenu}
          menu={{ onQuery, query }}
          opens="menu"
        >
          <span>
            Sort by <b>{SORTS[query.sort]}</b>
          </span>
          <Icon path={chevronDownIcon} />
        </OnDemandMenu>
      </div>
    </div>
  );
}
