/**
 * Hooks the settings islands share.
 *
 * `useUnsavedGuard` keeps a draft from being lost silently: while `dirty()`
 * answers true, leaving the page asks the browser's own question, and a
 * workspace switch asks `confirmMessage` first; a reader who accepts has the
 * draft discarded through `onDiscard` once the switch actually proceeds.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type ApiCall, useApi } from "../../../islands/core/index.ts";
import {
  WORKSPACE_CHANGE_REQUEST_EVENT,
  type WorkspaceChangeRequestDetail,
} from "../../../lib/workspace-context.ts";

export function useUnsavedGuard(
  options: {
    readonly dirty: () => boolean;
    readonly confirmMessage: string;
    readonly onDiscard: () => void;
  },
): void {
  const dirty = useEffectEvent(options.dirty);
  const discard = useEffectEvent(options.onDiscard);
  const { confirmMessage } = options;
  useEffect(() => {
    const beforeUnload = (event: Event) => {
      if (!dirty()) return;
      event.preventDefault();
      (event as BeforeUnloadEvent).returnValue = true;
    };
    const workspaceChange = (event: Event) => {
      if (!dirty()) return;
      if (!globalThis.confirm(confirmMessage)) {
        event.preventDefault();
        return;
      }
      (event as CustomEvent<WorkspaceChangeRequestDetail>).detail.onProceed(
        () => discard(),
      );
    };
    globalThis.addEventListener("beforeunload", beforeUnload);
    globalThis.addEventListener(
      WORKSPACE_CHANGE_REQUEST_EVENT,
      workspaceChange,
    );
    return () => {
      globalThis.removeEventListener("beforeunload", beforeUnload);
      globalThis.removeEventListener(
        WORKSPACE_CHANGE_REQUEST_EVENT,
        workspaceChange,
      );
    };
  }, [confirmMessage]);
}

/** Tells whoever mounted the island, once, that its first answer is in. */
export function useSettled(
  settled: boolean,
  onSettled: (() => void) | undefined,
): void {
  const tell = useRef(onSettled);
  useEffect(() => {
    if (!settled) return;
    tell.current?.();
    tell.current = undefined;
  }, [settled]);
}

/**
 * Goes to the control the address names (`#time-zone`): an island draws it
 * too late for the browser to find it by itself.
 */
export function useAddressedControl(drawn: boolean): void {
  useEffect(() => {
    const id = globalThis.location.hash.slice(1);
    const found = drawn && id ? document.getElementById(id) : null;
    const control = found?.matches("fieldset")
      ? found.querySelector<HTMLElement>("input:checked, input")
      : found;
    control?.focus();
  }, [drawn]);
}

/**
 * `useApi` for a list that is changed on the page: it goes on showing the last
 * answer while it asks again.
 */
export function useKeptApi<T>(call: ApiCall<T>): ReturnType<typeof useApi<T>> {
  const state = useApi(call);
  const [kept, setKept] = useState<T | undefined>();
  if (state.data !== undefined && state.data !== kept) setKept(state.data);
  const data = state.data ?? kept;
  return { ...state, ...(data === undefined ? {} : { data }) };
}

/**
 * Keeps the focus in a list when the row that had it is gone, or has nothing
 * to press any more: on the next row that has, or the last one before it.
 * `otherwise` takes it when no row does. Whoever went on to something else
 * while the answer was on its way is left there.
 */
export function focusRow(
  list: HTMLElement | null | undefined,
  index: number,
  otherwise?: HTMLElement | null,
): void {
  const at = document.activeElement;
  // On nothing, in the list, or still in the question that was answered.
  const free = !at || at === document.body || list?.contains(at) ||
    at.closest('[role="alertdialog"]');
  if (!free) return;
  const rows = [...list?.children ?? []];
  const button = [...rows.slice(index), ...rows.slice(0, index).reverse()]
    .map((row) => row.querySelector<HTMLElement>("button"))
    .find((found) => found !== null);
  (button ?? otherwise)?.focus();
}
