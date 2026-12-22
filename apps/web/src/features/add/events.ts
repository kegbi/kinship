/**
 * Telling the page that something was added or changed, so what it already
 * shows can follow. A surface that shows the new thing answers with
 * `preventDefault()`; when none does, a short message says it was saved,
 * because the member would otherwise see nothing happen.
 */

import { toast } from "../../islands/core/index.ts";

/** `detail` is the saved contact. */
export const CONTACT_CHANGED_EVENT = "kinship:interaction-created";
/** A task was added, changed, or finished somewhere. */
export const TASK_CHANGED_EVENT = "kinship:task-changed";
/** `detail` names the person: `{ personId }`. */
export const REMINDER_CHANGED_EVENT = "kinship:reminder-changed";

export function announce(name: string, detail: unknown, saved: string): void {
  const event = new CustomEvent(name, { cancelable: true, detail });
  if (globalThis.dispatchEvent(event)) toast(saved, "success");
}
