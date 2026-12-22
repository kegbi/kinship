/**
 * The journal as its reader sees it (JOURNAL-001): days, newest first, each
 * with what was written, how the day was, and what was linked to it.
 *
 * The API lists posts, ratings, and linked activities one by one, by the clock
 * in UTC; here they come together under the member's own day. Nothing in this
 * module touches the page or the network.
 */

import type {
  JournalDayRatingInput,
  JournalStoredDayRating,
  JournalStoredPost,
  JournalTimelineItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { dayOf } from "../../lib/when.ts";
import { splitWords } from "../add/contact-draft.ts";

type Item = JournalTimelineItem;
export type PostItem = Extract<Item, { type: "post" }>;
export type RatingItem = Extract<Item, { type: "day-rating" }>;
export type ActivityItem = Extract<Item, { type: "activity" }>;

export interface JournalDay {
  readonly activities: readonly ActivityItem[];
  readonly day: string;
  readonly posts: readonly PostItem[];
  /** A day has one rating at most. */
  readonly rating?: RatingItem | undefined;
}

/** The items by day, both newest first. */
export function journalDays(
  items: readonly Item[],
  timeZone: string,
): readonly JournalDay[] {
  const days = new Map<string, Item[]>();
  for (const item of items) {
    const day = item.type === "day-rating"
      ? item.dayRating.ratedOn
      : dayOf(item.occurredAt, timeZone);
    days.set(day, [...days.get(day) ?? [], item]);
  }
  return [...days].map(([day, all]) => ({
    activities: all.filter((item) => item.type === "activity"),
    day,
    posts: all.filter((item) => item.type === "post"),
    rating: all.find((item) => item.type === "day-rating"),
  })).sort((one, other) => other.day.localeCompare(one.day));
}

/** That day, or an empty one when nothing of it is shown. */
export function dayIn(
  days: readonly JournalDay[],
  day: string,
): JournalDay {
  return days.find((candidate) => candidate.day === day) ??
    { activities: [], day, posts: [] };
}

/** Adds items or puts them in the place of their older selves. */
export function withItems(
  items: readonly Item[],
  changed: readonly Item[],
): readonly Item[] {
  const replaced = (item: Item) =>
    changed.some((other) =>
      other.id === item.id ||
      other.type === "day-rating" && item.type === "day-rating" &&
        other.dayRating.ratedOn === item.dayRating.ratedOn
    );
  return [...items.filter((item) => !replaced(item)), ...changed]
    .sort((one, other) =>
      Date.parse(other.occurredAt) - Date.parse(one.occurredAt)
    );
}

/**
 * Whether a day without a rating really has none. The list comes in pages, and
 * a rating stands at the start of its day in UTC, so one may still be to come
 * when the last item read is not older than that.
 */
export function ratingIsKnown(
  day: string,
  /** When the last item read was, while there are more. */
  reached: string | undefined,
): boolean {
  return !reached || Date.parse(`${day}T00:00Z`) > Date.parse(reached);
}

export interface PostWords {
  readonly body: string;
  readonly title?: string;
}

/** What new words send: their first line names them when more follows. */
export function newPostWords(words: string): PostWords {
  const { rest, title } = splitWords(words);
  // One line, or a first line too long for a title: all of it is the text.
  return rest && rest !== words.trim()
    ? { body: rest, title }
    : { body: words.trim() };
}

export interface RatingChange {
  /** The item that goes away. */
  readonly gone?: string;
  readonly input?: JournalDayRatingInput;
  /** The item that shows that day's rating by now. */
  readonly itemId?: string;
}

/**
 * What saving an entry of `from` asks of the ratings, or nothing.
 *
 * A rating belongs to a day, yet an entry and its rating are one thing to
 * whoever wrote them. So words that move to another day take the rating along,
 * unless it still says something about the old day, or the new one has its own.
 * A rating with a remark is an entry too: it never goes without being asked.
 */
export function ratingChange(
  from: JournalDay,
  to: { readonly day: string; readonly rating: number | undefined },
  days: readonly JournalDay[],
): RatingChange | undefined {
  const was = from.rating?.dayRating;
  const there = dayIn(days, to.day).rating;
  const moved = to.day !== from.day;
  const gone = from.rating && !was?.comment &&
      (moved ? !there && from.posts.length < 2 : to.rating === undefined)
    ? { gone: from.rating.id }
    : {};
  if (to.rating === undefined) return "gone" in gone ? gone : undefined;
  if (to.rating === was?.rating && !("gone" in gone)) return undefined;
  return {
    ...gone,
    ...(there ? { itemId: there.id } : {}),
    input: {
      ...(there?.dayRating.comment ? { comment: there.dayRating.comment } : {}),
      ratedOn: to.day,
      rating: to.rating,
    },
  };
}

/**
 * A saved post as the list has it. What was there before keeps its `itemId`,
 * which is not the post's own when it was imported; the same goes for ratings.
 */
export function postItem(
  { body, id, occurredAt, title, updatedAt }: JournalStoredPost,
  itemId = id,
): PostItem {
  return {
    id: itemId,
    occurredAt,
    post: { body, id, ...(title ? { title } : {}), updatedAt },
    type: "post",
  };
}

/** A saved rating as the list has it. */
export function ratingItem(
  { comment, id, ratedOn, rating }: JournalStoredDayRating,
  itemId = id,
): RatingItem {
  return {
    dayRating: { ...(comment ? { comment } : {}), id, ratedOn, rating },
    id: itemId,
    occurredAt: `${ratedOn}T00:00:00.000Z`,
    type: "day-rating",
  };
}
