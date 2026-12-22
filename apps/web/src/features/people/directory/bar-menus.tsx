/** What opens over the People bar: whose tag to show, and in which order. */

import type { PeopleDirectoryLifecycle } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { type Findable, FindMenu } from "@/components/ui/find-menu.tsx";
import {
  Menu,
  MenuCheck,
  MenuChoices,
  MenuLine,
} from "@/components/ui/menu.tsx";
import type { MenuPart } from "@/components/ui/on-demand-menu.tsx";
import { sentence } from "../../../lib/when.ts";
import { type ListQuery, SORT_ORDER, SORTS } from "./people-list.ts";
import { findCarriedTags, type TagChoice } from "./tags.ts";

export interface TagMenuProps extends MenuPart {
  readonly lifecycle: PeopleDirectoryLifecycle;
  readonly onChange: (tag: Findable | undefined) => void;
  readonly value: Findable | undefined;
  readonly workspaceId: string;
}

export function TagMenu(
  { lifecycle, workspaceId, ...menu }: TagMenuProps,
) {
  return (
    <FindMenu<TagChoice>
      {...menu}
      any="Any tag"
      empty="Nobody has a tag yet."
      find={findCarriedTags(lifecycle, workspaceId)}
      findLabel="Find a tag"
      label="Show people with a tag"
      none="No tag by that name."
      note={({ count }) => count}
    />
  );
}

export interface SortMenuProps extends MenuPart {
  readonly onQuery: (query: ListQuery) => void;
  readonly query: ListQuery;
}

export function SortMenu({ onQuery, query, trigger }: SortMenuProps) {
  return (
    <Menu label="Sort by" trigger={trigger}>
      <MenuChoices
        choices={SORT_ORDER.map((sort) => ({
          name: sentence(SORTS[sort]),
          value: sort,
        }))}
        label="Sort by"
        onChange={(sort) => onQuery({ ...query, sort })}
        value={query.sort}
      />
      <MenuLine />
      <MenuCheck
        checked={query.starredFirst}
        onChange={(starredFirst) => onQuery({ ...query, starredFirst })}
      >
        Starred first
      </MenuCheck>
    </Menu>
  );
}
