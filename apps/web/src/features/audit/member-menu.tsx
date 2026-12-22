import { useEffect, useEffectEvent } from "react";
import { Menu, MenuChoices } from "@/components/ui/menu.tsx";
import type { ApiState } from "../../islands/core/index.ts";
import type { MenuPart } from "../../components/ui/on-demand-menu.tsx";
import type { Filters } from "./audit.ts";
import type { MemberNames } from "./sentences.ts";

export interface MemberMenuProps extends MenuPart {
  readonly names: MemberNames;
  readonly namesAre: ApiState<unknown>["status"];
  readonly onChoose: (by: Filters["by"]) => void;
  /** The members' names are wanted now. */
  readonly onOpen: () => void;
  readonly value: Filters["by"];
}

/** Choosing whose doings the history is to show. */
export function MemberMenu({ trigger, ...choices }: MemberMenuProps) {
  return (
    <Menu align="start" label="Show what was done by" trigger={trigger}>
      <Members {...choices} />
    </Menu>
  );
}

function Members(props: Omit<MemberMenuProps, keyof MenuPart>) {
  const { names, namesAre } = props;
  const opened = useEffectEvent(props.onOpen);
  useEffect(() => opened(), []);
  const others = [...names.all ?? []]
    .filter(([id]) => id !== names.self)
    .map(([value, name]) => ({ name, value }))
    .sort((one, other) => one.name.localeCompare(other.name));
  const choices = [
    { name: "Anyone", value: "" },
    { name: "You", value: names.self },
    ...others,
  ];
  return (
    <>
      <MenuChoices
        choices={choices}
        label="Done by"
        onChange={(id) => {
          const name = choices.find(({ value }) => value === id)?.name;
          props.onChoose(id && name ? { id, name } : undefined);
        }}
        value={props.value?.id ?? ""}
      />
      {namesAre === "ready" ? null : (
        <p className="small quiet px-3 py-2">
          {namesAre === "problem" || namesAre === "unavailable"
            ? "The other names didn’t load."
            : "Loading…"}
        </p>
      )}
    </>
  );
}
