/**
 * Saving an entry. Its words and the day's rating are two things to the API,
 * so they are sent in turn, and only a whole success changes the page. Each
 * step can be sent again without harm, so trying again finishes what is left.
 */

import {
  type ApiResult,
  deleteJournalItem,
  type JournalStoredPost,
  type JournalTimelineItem,
  saveJournalDayRating,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { postItem, type RatingChange, ratingItem } from "./journal.ts";

export interface EntrySaved {
  /** The items that went away. */
  readonly gone: readonly string[];
  readonly items: readonly JournalTimelineItem[];
}

export async function saveEntry(
  entry: {
    /** The item that shows the post, when it was there before. */
    readonly itemId?: string;
    readonly post?:
      | (() => Promise<ApiResult<{ readonly post: JournalStoredPost }>>)
      | undefined;
    readonly rating?: RatingChange | undefined;
  },
  workspaceId: string,
): Promise<ApiResult<EntrySaved>> {
  const { gone, input, itemId } = entry.rating ?? {};
  const items: JournalTimelineItem[] = [];
  if (input) {
    const answer = await saveJournalDayRating(input, workspaceId);
    if (!answer.ok) return answer;
    items.push(ratingItem(answer.value.rating, itemId));
  }
  if (entry.post) {
    const answer = await entry.post();
    if (!answer.ok) return answer;
    items.push(postItem(answer.value.post, entry.itemId));
  }
  if (gone) {
    const answer = await deleteJournalItem(gone, workspaceId);
    if (!answer.ok && answer.problem.status !== 404) return answer;
  }
  return { ok: true, value: { gone: gone ? [gone] : [], items } };
}
