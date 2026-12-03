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
