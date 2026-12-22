/** The kinds of contact, as every form and list names and draws them. */

import {
  callIcon,
  coffeeIcon,
  messageIcon,
  noteIcon,
} from "../../lib/icons.ts";
import type { ContactKind } from "./openers.ts";

/** The order they are offered in. */
export const CONTACT_KINDS: readonly ContactKind[] = [
  "note",
  "call",
  "conversation",
  "activity",
];

export const KIND_NAMES: Readonly<Record<ContactKind, string>> = {
  activity: "Met up",
  call: "Call",
  conversation: "Message",
  note: "Note",
};

export const KIND_ICONS: Readonly<Record<ContactKind, string>> = {
  activity: coffeeIcon,
  call: callIcon,
  conversation: messageIcon,
  note: noteIcon,
};
