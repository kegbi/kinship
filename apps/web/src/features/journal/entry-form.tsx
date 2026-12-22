/**
 * Changing an entry where it stands: its words, when it was, and how the day
 * was; or only the day's rating with a remark.
 */

import { useRef, useState } from "react";
import {
  getJournalItem,
  updateJournalPost,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { settle, UNSURE } from "../../islands/core/index.ts";
import { instantAt, longDay, wallClock } from "../../lib/when.ts";
import { DotsField } from "./dots.tsx";
import { EditForm } from "./edit-form.tsx";
import {
  type JournalDay,
  type PostItem,
  ratingChange,
  type RatingItem,
} from "./journal.ts";
import { saveEntry } from "./save-entry.ts";
import type { JournalView } from "./use-journal.ts";

export interface EntryFormProps<Item = PostItem | RatingItem> {
  readonly day: JournalDay;
  readonly item: Item;
  readonly journal: JournalView;
  readonly onClose: () => void;
}

export function EntryForm({ item, ...rest }: EntryFormProps) {
  return item.type === "post"
    ? <PostForm {...rest} item={item} />
    : <RatingForm {...rest} item={item} />;
}

/** Leaves a form; a save that failed may have gone through in part. */
function closeAfter(
  problem: string,
  { journal, onClose }: EntryFormProps<unknown>,
) {
  onClose();
  if (problem) journal.refresh();
}

function PostForm(props: EntryFormProps<PostItem>) {
  const { day, item, journal } = props;
  const { effectiveTimezone: zone, locale, workspaceId } = journal.member;
  const { post } = item;
  const wall = wallClock(item.occurredAt, zone);
  const [rating, setRating] = useState(day.rating?.dayRating.rating);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const revision = useRef(post.updatedAt);

  const save = async (fields: FormData) => {
    const text = (name: string) => String(fields.get(name) ?? "").trim();
    const title = text("title");
    const body = text("body");
    const at = text("when");
    const occurredAt = at === wall ? item.occurredAt : instantAt(at, zone);
    if (!title && !body) {
      return setProblem("Write something, or delete the entry instead.");
    }
    if (!occurredAt) return setProblem("Pick a day and a time.");
    const change = ratingChange(
      day,
      { day: at.slice(0, 10), rating },
      journal.days,
    );
    // Words need a text; a title alone is one.
    const input = {
      ...(title && body ? { title } : {}),
      body: body || title,
      occurredAt,
    };
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      saveEntry({
        itemId: item.id,
        post: () =>
          updateJournalPost(post.id, {
            ...input,
            expectedUpdatedAt: revision.current,
          }, workspaceId),
        rating: change,
      }, workspaceId)
    );
    if (answer.data) {
      journal.apply(answer.data);
      return props.onClose();
    }
    if (answer.problem?.code === "journal_post_stale") {
      const now = await settle(() => getJournalItem(item.id, workspaceId));
      if (now.data?.item.type === "post") {
        revision.current = now.data.item.post.updatedAt;
      }
      setProblem(
        "This entry was changed somewhere else meanwhile. Press Save again to go ahead with yours.",
      );
    } else setProblem(answer.problem?.detail ?? UNSURE);
    setBusy(false);
  };

  return (
    <EditForm
      busy={busy}
      end={journal.ratingKnown(day.day) || day.rating
        ? (
          <DotsField
            disabled={busy}
            onChange={setRating}
            optional={!day.rating?.dayRating.comment}
            value={rating}
          />
        )
        : null}
      label={`Edit ${post.title ?? longDay(day.day, locale)}`}
      onClose={() => closeAfter(problem, props)}
      onSave={(fields) => void save(fields)}
      problem={problem}
    >
      <input
        aria-label="Title"
        className="writing-title"
        defaultValue={post.title}
        maxLength={500}
        name="title"
        placeholder="Title"
        readOnly={busy}
      />
      <textarea
        aria-label="Entry"
        defaultValue={post.body}
        maxLength={50_000}
        name="body"
        readOnly={busy}
      />
      <label className="writing-when">
        When
        <input
          defaultValue={wall}
          name="when"
          readOnly={busy}
          type="datetime-local"
        />
      </label>
    </EditForm>
  );
}

function RatingForm(props: EntryFormProps<RatingItem>) {
  const { item, journal } = props;
  const { locale, workspaceId } = journal.member;
  const { comment, ratedOn } = item.dayRating;
  const day = longDay(ratedOn, locale);
  const [rating, setRating] = useState<number | undefined>(
    item.dayRating.rating,
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const save = async (fields: FormData) => {
    const words = String(fields.get("comment") ?? "").trim();
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      saveEntry({
        rating: {
          input: {
            ...(words ? { comment: words } : {}),
            ratedOn,
            rating: rating ?? item.dayRating.rating,
          },
          itemId: item.id,
        },
      }, workspaceId)
    );
    if (answer.data) {
      journal.apply(answer.data);
      return props.onClose();
    }
    setProblem(answer.problem?.detail ?? UNSURE);
    setBusy(false);
  };
  return (
    <EditForm
      busy={busy}
      end={<DotsField disabled={busy} onChange={setRating} value={rating} />}
      label={`Edit how ${day} was`}
      onClose={() => closeAfter(problem, props)}
      onSave={(fields) => void save(fields)}
      problem={problem}
    >
      <textarea
        aria-label="A remark"
        defaultValue={comment}
        maxLength={10_000}
        name="comment"
        placeholder="Anything to add?"
        readOnly={busy}
      />
    </EditForm>
  );
}
