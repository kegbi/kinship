/**
 * Words that are not saved yet hold the page: leaving it asks first, and a
 * workspace switch waits. A dialog asks its own question when it is closed.
 */

import { type RefObject, useEffect } from "react";
import { WORKSPACE_CHANGE_REQUEST_EVENT } from "../../lib/workspace-context.ts";

export function useUnsavedGuard(dirty: RefObject<boolean>): void {
  useEffect(() => {
    const hold = (event: Event) => {
      if (dirty.current) event.preventDefault();
    };
    globalThis.addEventListener("beforeunload", hold);
    globalThis.addEventListener(WORKSPACE_CHANGE_REQUEST_EVENT, hold);
    return () => {
      globalThis.removeEventListener("beforeunload", hold);
      globalThis.removeEventListener(WORKSPACE_CHANGE_REQUEST_EVENT, hold);
    };
  }, [dirty]);
}
