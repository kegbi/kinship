/**
 * The calendar feed, at the end of the preferences: an address a calendar app
 * subscribes to, to show the member's dates and reminders. The address is
 * shown once, right after it is made. A new one replaces it, and turning the
 * feed off ends it.
 *
 * Another window may have changed the feed meanwhile. The server then answers
 * 409 to turning it on and 404 to the rest, and the section reads it again.
 */

import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ApiResult,
  type CalendarFeed,
  type CalendarFeedIssued,
  createCalendarFeed,
  getCalendarFeed,
  revokeCalendarFeed,
  rotateCalendarFeed,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  mountIsland,
  settle,
  UNSURE,
  useApi,
  useMember,
} from "../../../islands/core/index.ts";
import type { Member } from "../../../lib/member.ts";
import { Ago } from "../ago.tsx";
import { ShownOnce } from "../copy.tsx";

export const CALENDAR_FEED_ISLAND = "settings-calendar-feed";

export function CalendarFeedSettings() {
  const member = useMember();
  return (
    <>
      <h2 id="calendar-feed-heading">Calendar feed</h2>
      <p className="mb-3 max-w-[64ch]">
        See birthdays, other dates, and reminders in your calendar app.
      </p>
      {member === "failed"
        ? <Failed>This part didn’t load.</Failed>
        : member
        ? <Feed member={member} />
        : <Loading lines={1} />}
    </>
  );
}

function Feed({ member }: { readonly member: Member }) {
  const { workspaceId } = member;
  const read = useApi(
    useCallback(() => getCalendarFeed(workspaceId), [workspaceId]),
  );
  // How it is since the page changed it.
  const [now, setNow] = useState<
    { readonly feed: CalendarFeed | undefined } | undefined
  >();
  const [address, setAddress] = useState("");
  const [asking, setAsking] = useState<"new" | "off" | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  /** Stands where the feed can be turned on, or its address replaced. */
  const next = useRef<HTMLButtonElement>(null);

  if (read.status === "loading" || read.status === "idle") {
    return <Loading lines={1} />;
  }
  if (!read.data) {
    return <Failed onRetry={read.reload}>Your feed didn’t load.</Failed>;
  }
  const feed = now ? now.feed : read.data.feed;

  const change = async <T,>(
    call: (workspaceId: string) => Promise<ApiResult<T>>,
    landed: (value: T) => void,
    changedElsewhere: number,
  ) => {
    setBusy(true);
    setProblem("");
    const answer = await settle(() => call(workspaceId));
    if (answer.data) {
      flushSync(() => {
        setBusy(false);
        setAsking(undefined);
        landed(answer.data!);
      });
      next.current?.focus();
      return;
    }
    const current = answer.problem?.status === changedElsewhere
      ? await settle(() => getCalendarFeed(workspaceId))
      : undefined;
    setBusy(false);
    if (current?.data) {
      setNow({ feed: current.data.feed });
      setAsking(undefined);
      setProblem("It was changed in another window. This is how it is now.");
    } else setProblem(answer.problem?.detail ?? UNSURE);
  };
  const issued = (value: CalendarFeedIssued) => {
    setNow({ feed: value.feed });
    setAddress(value.url);
  };

  return (
    <>
      {feed && !address
        ? (
          <p className="mb-3">
            <b>On.</b> {feed.lastUsedAt
              ? (
                <>
                  A calendar app read it{" "}
                  <Ago instant={feed.lastUsedAt} member={member} />.
                </>
              )
              : "No calendar app has read it yet."}
          </p>
        )
        : null}
      {problem && !asking
        ? <p className="problem mb-3" role="alert">{problem}</p>
        : null}
      {address
        ? (
          <ShownOnce
            label="Address"
            onDone={() => {
              flushSync(() => setAddress(""));
              next.current?.focus();
            }}
            title="Copy this address now"
            value={address}
            what="the address"
          >
            It is shown only this once. Add it to your calendar app as a
            subscription. Whoever has it can see the names, dates, and reminders
            in it.
          </ShownOnce>
        )
        : feed
        ? (
          <div className="form-actions">
            <Button
              onClick={() => {
                setProblem("");
                setAsking("new");
              }}
              ref={next}
              variant="outline"
            >
              New address
            </Button>
            <Button
              onClick={() => {
                setProblem("");
                setAsking("off");
              }}
              variant="ghost"
            >
              Turn off
            </Button>
          </div>
        )
        : (
          <Button
            disabled={busy}
            onClick={() => void change(createCalendarFeed, issued, 409)}
            ref={next}
            variant="outline"
          >
            Turn on
          </Button>
        )}
      <ConfirmDialog
        busy={busy}
        confirmLabel="New address"
        onCancel={() => setAsking(undefined)}
        onConfirm={() => void change(rotateCalendarFeed, issued, 404)}
        open={asking === "new"}
        problem={problem}
        title="Get a new address?"
      >
        The old one stops working at once. Calendar apps that use it need the
        new one.
      </ConfirmDialog>
      <ConfirmDialog
        busy={busy}
        confirmLabel="Turn off"
        onCancel={() => setAsking(undefined)}
        onConfirm={() =>
          void change(
            revokeCalendarFeed,
            () => setNow({ feed: undefined }),
            404,
          )}
        open={asking === "off"}
        problem={problem}
        title="Turn off the calendar feed?"
      >
        Its address stops working at once, and calendar apps that use it no
        longer update.
      </ConfirmDialog>
    </>
  );
}

/** Mounts the section over the region `preferences.astro` drew. */
export function mountCalendarFeed(root: ParentNode = document): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-calendar-feed-surface]",
  );
  if (!container) return () => undefined;
  return mountIsland(
    container,
    CALENDAR_FEED_ISLAND,
    <CalendarFeedSettings />,
  );
}
