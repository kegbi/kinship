import { type ComponentType, useState } from "react";
import { toast } from "./toast.ts";

/**
 * A part that opens over the page: a dialog, a menu. Its code is a third of
 * what the page would load, so it comes when somebody first asks for it.
 * Answers the part once it is here, and the function that asks for it.
 */
export function useOnDemand<Props>(
  load: () => Promise<ComponentType<Props>>,
): readonly [ComponentType<Props> | undefined, () => void] {
  const [part, setPart] = useState<ComponentType<Props>>();
  const ask = () => {
    if (part) return;
    load().then(
      (loaded) => setPart(() => loaded),
      // A browser that failed to load a part does not try again by itself.
      () => toast("That didn’t open. Reload the page and try again.", "error"),
    );
  };
  return [part, ask];
}
