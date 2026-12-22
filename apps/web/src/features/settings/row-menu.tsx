import { OnDemandMenu } from "../../components/ui/on-demand-menu.tsx";
import type { RowEndingProps } from "./row-ending.tsx";

const loadEnding = async () => (await import("./row-ending.tsx")).RowEnding;

/** The three dots of a row, with the one thing behind them that ends it. */
export function RowMenu(
  { disabled = false, ...ending }: Omit<RowEndingProps, "trigger">,
) {
  return (
    <OnDemandMenu
      aria-label={`More for ${ending.name}`}
      disabled={disabled}
      load={loadEnding}
      menu={ending}
      opens="menu"
    />
  );
}
