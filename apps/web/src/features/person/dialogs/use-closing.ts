/** Leaves a dialog that has nothing to show, after saying why. */

import { useEffect, useEffectEvent } from "react";

export function useClosing(now: boolean, leave: () => void): void {
  const go = useEffectEvent(leave);
  useEffect(() => {
    if (now) go();
  }, [now]);
}
