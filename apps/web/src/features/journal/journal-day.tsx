/**
 * One day of the journal: its date and how it was on the left, and what was
 * written and linked beside it, to be read as text. Each entry has three dots
 * to change it where it stands or to delete it.
 */

import { type ReactNode, useState } from "react";
import { daysBetween, exactTime, formatDay, longDay } from "../../lib/when.ts";
import { useOnDemand } from "../../islands/core/on-demand.ts";
import { OnDemandMenu } from "../../components/ui/on-demand-menu.tsx";
import { Dots } from "./dots.tsx";
import type { EntryFormProps } from "./entry-form.tsx";
import type { Removal } from "./entry-menu.tsx";
import type {
  ActivityItem,
  JournalDay,
  PostItem,
  RatingItem,
} from "./journal.ts";
import type { JournalView } from "./use-journal.ts";

export interface DayProps {
  readonly day: JournalDay;
  /** On a page of its own, its date is the page's heading. */
  readonly alone?: boolean;
  readonly journal: JournalView;
}

export function Day({ alone = false, day, journal }: DayProps) {
  const { locale } = journal.member;
  const Heading = alone ? "h1" : "h2";
  const { rating } = day;
  const isToday = day.day === journal.today;
  const near = Math.abs(daysBetween(day.day, journal.today)) < 300;
  return (
    <li className="journal-day">
      <div className="journal-date">
        <Heading>
          <time
            dateTime={day.day}
            title={formatDay(day.day, locale, { dateStyle: "full" })}
          >
            <span className={isToday ? "mark" : undefined}>
              {isToday
                ? "Today"
                : formatDay(day.day, locale, { weekday: "long" })}
            </span>{" "}
            <small>
              {formatDay(day.day, locale, {
                day: "numeric",
                month: "long",
                ...(near ? {} : { year: "numeric" }),
              })}
            </small>
          </time>
        </Heading>
        {rating ? <Dots rating={rating.dayRating.rating} /> : null}
      </div>
      <div className="journal-said">
        {day.posts.map((item) => (
          <Post
            alone={alone}
            day={day}
            item={item}
            journal={journal}
            key={item.id}
          />
        ))}
        {rating && (rating.dayRating.comment || day.posts.length === 0)
          ? <Rated day={day} item={rating} journal={journal} />
          : null}
        {day.activities.map((item) => (
          <Linked item={item} journal={journal} key={item.id} />
        ))}
      </div>
    </li>
  );
}

function Paragraphs({ children }: { readonly children: string }) {
  return children.split(/\n\s*\n/).filter((text) => text.trim()).map((
    text,
    index,
  ) => <p key={index}>{text}</p>);
}

/** The focus comes back to the three dots that opened the form. */
function focusMenu(entry: HTMLElement | null) {
  entry?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
}

/** What is said, with the three dots that change or delete it. */
function Entry(
  props: {
    readonly children: ReactNode;
    readonly className?: string;
    /** What can be changed; what is only linked can just be taken away. */
    readonly edits?: Pick<EntryFormProps, "day" | "item">;
    readonly journal: JournalView;
    /** What the dots are about: "More for First snow". */
    readonly name: string;
    readonly removal: Removal;
    readonly title?: string;
  },
) {
  const { edits, journal, removal } = props;
  const [is, setIs] = useState<"back" | "edited" | "read">("read");
  const [EntryForm, askForForm] = useOnDemand(async () =>
    (await import("./entry-form.tsx")).EntryForm
  );
  if (is === "edited" && edits && EntryForm) {
    const back = () => setIs("back");
    return <EntryForm {...edits} journal={journal} onClose={back} />;
  }
  const label = `More for ${props.name}`;
  const edit = () => {
    askForForm();
    setIs("edited");
  };
  return (
    <article
      className={`journal-entry ${props.className ?? ""}`}
      ref={is === "back" ? focusMenu : undefined}
      title={props.title}
    >
      {props.children}
      <OnDemandMenu
        aria-label={label}
        load={async () => (await import("./entry-menu.tsx")).EntryMenu}
        menu={{ journal, label, onEdit: edits && edit, removal }}
        opens="menu"
      />
    </article>
  );
}

function Post(
  { alone, day, item, journal }: Required<DayProps> & {
    readonly item: PostItem;
  },
) {
  const { member } = journal;
  const { body, title } = item.post;
  const Title = alone ? "h2" : "h3";
  // The day's rating goes with the only entry it stands beside.
  const rating = day.posts.length === 1 && !day.rating?.dayRating.comment
    ? day.rating
    : undefined;
  return (
    <Entry
      edits={{ day, item }}
      journal={journal}
      name={title ?? longDay(day.day, member.locale)}
      removal={{
        detail: rating
          ? "The day’s rating goes with it. This can’t be undone."
          : "This can’t be undone.",
        itemIds: [...rating ? [rating.id] : [], item.id],
        label: "Delete",
        question: `Delete ${title ? `“${title}”` : "this entry"}?`,
      }}
      title={exactTime(item.occurredAt, member)}
    >
      {title
        ? (
          <Title>
            {alone ? title : <a href={`/app/journal/${item.id}`}>{title}</a>}
          </Title>
        )
        : null}
      <Paragraphs>{body}</Paragraphs>
    </Entry>
  );
}

/** How a day was when nothing else is written about it, or with a remark. */
function Rated(
  { day, item, journal }: DayProps & { readonly item: RatingItem },
) {
  const { comment, ratedOn } = item.dayRating;
  const name = longDay(ratedOn, journal.member.locale);
  return (
    <Entry
      className="quiet"
      edits={{ day, item }}
      journal={journal}
      name={`how ${name} was`}
      removal={{
        detail: "This can’t be undone.",
        itemIds: [item.id],
        label: "Delete",
        question: `Delete how ${name} was?`,
      }}
    >
      {comment ? <Paragraphs>{comment}</Paragraphs> : null}
    </Entry>
  );
}

/** Something that was logged as a contact, with who was there. */
function Linked(
  { item, journal }: Omit<DayProps, "day"> & { readonly item: ActivityItem },
) {
  const { participants, summary } = item.activity;
  return (
    <Entry
      className="journal-linked"
      journal={journal}
      name={summary}
      removal={{
        detail: "It stays in the history of everyone who was there.",
        itemIds: [item.id],
        label: "Remove from the journal",
        question: `Remove “${summary}” from the journal?`,
      }}
      title={exactTime(item.occurredAt, journal.member)}
    >
      <p>
        {summary}
        {participants.map(({ id, name }, index) => (
          <span key={id}>
            {index === 0
              ? " with "
              : index === participants.length - 1
              ? " and "
              : ", "}
            <a href={`/app/people/${id}`}>{name}</a>
          </span>
        ))}
      </p>
    </Entry>
  );
}
