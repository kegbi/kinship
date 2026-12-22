/**
 * The revision a change of an entry names. The page may have read the entry
 * again since its dialog opened, and then the later one counts.
 */

import type { PersonTimelineItem } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { usePerson } from "../person-context.ts";

export function useRevision(item: PersonTimelineItem | undefined): string {
  const { history, rail } = usePerson();
  const pinned = rail.notes.status === "ready" ? rail.notes.value.items : [];
  const now = [...history.items, ...pinned].find(({ id }) => id === item?.id);
  return now?.updatedAt ?? item?.updatedAt ?? "";
}
