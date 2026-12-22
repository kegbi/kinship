import { Menu, MenuChoices } from "@/components/ui/menu.tsx";
import type { MenuPart } from "@/components/ui/on-demand-menu.tsx";
import type { HISTORY_FILTERS, HistoryFilter } from "./history.ts";

/** What the history shows, one of a few. */
export function FilterMenu(
  { filters, onChange, trigger, value }: MenuPart & {
    readonly filters: typeof HISTORY_FILTERS;
    readonly onChange: (filter: HistoryFilter) => void;
    readonly value: HistoryFilter;
  },
) {
  const label = "Show in the history";
  return (
    <Menu label={label} trigger={trigger}>
      <MenuChoices
        choices={filters.map(({ filter, label: name }) => ({
          name,
          value: filter,
        }))}
        label={label}
        onChange={onChange}
        value={value}
      />
    </Menu>
  );
}
