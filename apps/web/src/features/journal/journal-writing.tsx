/**
 * Where the journal is written: an open field, how the day was, and Save. The
 * rest waits behind the three dots.
 */

import { type SubmitEvent, useRef, useState } from "react";
import { createJournalPost } from "../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { toast, useSaveOnce } from "../../islands/core/index.ts";
import { useUnsavedGuard } from "../../islands/core/unsaved.ts";
import { instantAt, longDay } from "../../lib/when.ts";
import { OnDemandMenu } from "../../components/ui/on-demand-menu.tsx";
import { DotsField } from "./dots.tsx";
import { dayIn, newPostWords, ratingChange } from "./journal.ts";
import { type EntrySaved, saveEntry } from "./save-entry.ts";
import type { Journal } from "./use-journal.ts";

const MORE = "More for this entry";

export function JournalWriting({ journal }: { readonly journal: Journal }) {
  const { member, today } = journal;
  const zone = member.effectiveTimezone;
  const [words, setWords] = useState("");
  // Until it is answered here, the question shows what the day already has;
  // `null` takes that back.
  const [answer, setAnswer] = useState<number | null | undefined>();
  // What a clock on the wall showed, once it is not about now.
  const [when, setWhen] = useState<string | undefined>();
  const [missing, setMissing] = useState("");
  const [said, setSaid] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const whenField = useRef<HTMLInputElement>(null);
  const unsaved = useRef(false);
  const saving = useSaveOnce<EntrySaved>();
  useUnsavedGuard(unsaved);
  const day = when?.slice(0, 10) ?? today;
  const from = dayIn(journal.days, day);
  const known = journal.ratingKnown(day);
  const own = from.rating?.dayRating;
  const rating = answer ??
    (answer === null && !own?.comment ? undefined : own?.rating);
  const ask = when === undefined ? "Write about today" : "Write about that day";

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const occurredAt = when === undefined
      ? new Date().toISOString()
      : instantAt(when, zone);
    const change = ratingChange(from, { day, rating }, journal.days);
    if (!occurredAt) {
      setMissing("Pick a day and a time.");
      whenField.current?.focus();
      return;
    }
    if (!words.trim() && !change) {
      setMissing("Write something, or say how it was.");
      field.current?.focus();
      return;
    }
    setMissing("");
    const saved = await saving.save((requestId) => {
      const post = { ...newPostWords(words), occurredAt, requestId };
      return () =>
        saveEntry({
          ...(post.body
            ? { post: () => createJournalPost(post, member.workspaceId) }
            : {}),
          rating: change,
        }, member.workspaceId);
    });
    if (!saved) return;
    unsaved.current = false;
    journal.apply(saved);
    setWords("");
    setAnswer(undefined);
    setWhen(undefined);
    setSaid("Saved.");
    // The entry may stand far down, where nobody is looking.
    if (day !== today) toast(`Saved under ${longDay(day, member.locale)}.`);
  };

  const problem = missing || saving.problem;
  return (
    <>
      <form
        aria-busy={saving.busy || undefined}
        className="writing"
        method="post"
        noValidate
        onChange={() => {
          unsaved.current = Boolean(field.current?.value.trim());
          setSaid("");
        }}
        onSubmit={submit}
      >
        <textarea
          aria-label={ask}
          maxLength={50_000}
          onChange={(event) => setWords(event.currentTarget.value)}
          placeholder={ask}
          readOnly={saving.locked}
          ref={field}
          value={words}
        />
        {when === undefined ? null : (
          <label className="writing-when">
            When
            <input
              onChange={(event) => setWhen(event.currentTarget.value)}
              readOnly={saving.locked}
              ref={whenField}
              type="datetime-local"
              value={when}
            />
          </label>
        )}
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        <div className="writing-end">
          {/* A rating that was not read yet would be overwritten unseen. */}
          {known || journal.is === "loading"
            ? (
              <DotsField
                disabled={saving.locked || !known}
                onChange={(next) => setAnswer(next ?? null)}
                optional={!own?.comment}
                value={rating}
              />
            )
            : null}
          <OnDemandMenu
            aria-label={MORE}
            disabled={saving.locked}
            load={async () => (await import("./writing-menu.tsx")).WritingMenu}
            menu={{ journal, label: MORE, onWhen: setWhen, when, whenField }}
            opens="menu"
          />
          <Button aria-disabled={saving.busy} type="submit">
            {saving.locked && !saving.busy ? "Try again" : "Save"}
          </Button>
        </div>
      </form>
      <p className="sr-only" role="status">{said}</p>
    </>
  );
}
