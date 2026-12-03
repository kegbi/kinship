/**
 * How long a sign-in step is allowed to wait, and how long a session lives.
 *
 * These are product decisions, not implementation details, so they are named
 * here once and every adapter and transport reads them from here rather than
 * restating a number.
 */

/**
 * How long a proved password waits for its second factor (REL-139). Fifteen
 * minutes leaves room to find a phone or a recovery code; the challenge row,
 * the challenge cookie, and the invitation challenge cookie all use it, and
 * the attempt counter on the row still ends the challenge sooner.
 */
export const MFA_CHALLENGE_SECONDS = 15 * 60;
export const MFA_CHALLENGE_MILLISECONDS = MFA_CHALLENGE_SECONDS * 1_000;

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** A session that was not remembered: fixed, and never extended. */
export const SESSION_DEFAULT_MILLISECONDS = 12 * HOUR;
/** A remembered session's horizon, from creation and from each slide. */
export const SESSION_REMEMBERED_MILLISECONDS = 14 * DAY;
/** A remembered session ends this long after creation, however active (REL-136). */
export const SESSION_REMEMBERED_CAP_MILLISECONDS = 30 * DAY;
/**
 * A slide is only worth a write when it moves the expiry at least this far,
 * so a busy session writes its expiry about once an hour, not once a minute.
 */
export const SESSION_SLIDE_MINIMUM_MILLISECONDS = HOUR;

/**
 * How long a session counts as having just authenticated (REL-137). A
 * sensitive action on a session younger than this needs no password; on an
 * older one it needs the current password, which rotates the session so the
 * next three hours need none. It counts from `created_at`, never from use, so
 * a remembered session that slides for a month is still asked.
 */
export const RECENT_AUTHENTICATION_MILLISECONDS = 3 * HOUR;

/** When a session stops counting as having just authenticated. */
export function recentlyAuthenticatedUntil(createdAt: Date): Date {
  return new Date(createdAt.getTime() + RECENT_AUTHENTICATION_MILLISECONDS);
}

/** Whether a session created at `createdAt` has just authenticated at `now`. */
export function isRecentlyAuthenticated(createdAt: Date, now: Date): boolean {
  return now.getTime() < recentlyAuthenticatedUntil(createdAt).getTime();
}

/** The expiry a session is created with (REL-136). */
export function newSessionExpiry(now: Date, remember: boolean): Date {
  return new Date(
    now.getTime() +
      (remember
        ? SESSION_REMEMBERED_MILLISECONDS
        : SESSION_DEFAULT_MILLISECONDS),
  );
}

/**
 * Whether a session was created remembered (REL-136).
 *
 * No flag is stored (the schema is unchanged): a session is remembered
 * exactly when its expiry lies more than twelve hours after its creation. That
 * is stable for the life of the row, because a non-remembered session's expiry
 * never moves, and a remembered session's is only ever moved later, from a
 * horizon that already started at fourteen days.
 */
export function isRememberedSession(
  session: { readonly createdAt: Date; readonly expiresAt: Date },
): boolean {
  return session.expiresAt.getTime() - session.createdAt.getTime() >
    SESSION_DEFAULT_MILLISECONDS;
}

/**
 * Where a valid remembered session's expiry should move to now, or nothing.
 *
 * The new expiry is fourteen days from now, but never later than thirty days
 * after creation. Nothing moves for a session that was not remembered, one
 * that has already expired, or one whose expiry would gain less than an hour.
 */
export function slidSessionExpiry(
  session: {
    readonly createdAt: Date;
    readonly expiresAt: Date;
    readonly now: Date;
  },
): Date | undefined {
  const now = session.now.getTime();
  if (
    !isRememberedSession(session) || session.expiresAt.getTime() <= now
  ) return undefined;
  const target = Math.min(
    now + SESSION_REMEMBERED_MILLISECONDS,
    session.createdAt.getTime() + SESSION_REMEMBERED_CAP_MILLISECONDS,
  );
  return target - session.expiresAt.getTime() >=
      SESSION_SLIDE_MINIMUM_MILLISECONDS
    ? new Date(target)
    : undefined;
}
