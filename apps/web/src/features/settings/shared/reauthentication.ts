/**
 * When a sensitive form shows its "Current password" field (REL-137).
 *
 * A session created less than three hours ago has just authenticated, so a
 * sensitive action needs no password. The session bootstrap says when that
 * stops (`recentlyAuthenticatedUntil`), and a form past that instant shows the
 * field up front. A form that did not know (an older cached session) or whose
 * clock disagreed with the server's finds out from the server's stable ask,
 * `403 reauthentication_required`, and shows the field then, keeping what the
 * reader had typed. Past the grace is not an expired session: that is a 401.
 */

/** The problem code the server answers when it needs the password. */
export const REAUTHENTICATION_REQUIRED = "reauthentication_required";

/** Whether this session has stopped counting as just authenticated. */
export function sessionNeedsPassword(
  session:
    | {
      readonly session?: { readonly recentlyAuthenticatedUntil?: string };
    }
    | undefined,
  now: number = Date.now(),
): boolean {
  const until = session?.session?.recentlyAuthenticatedUntil;
  if (until === undefined) return false;
  const instant = Date.parse(until);
  return Number.isFinite(instant) && instant <= now;
}

/**
 * The password a form carries, as a member to spread into the request, or
 * nothing when the form drew no password field or it is empty: the server
 * decides whether one was needed.
 */
export function enteredPassword(
  form: HTMLFormElement,
): { readonly password: string } | Record<never, never> {
  const value = new FormData(form).get("password");
  return typeof value === "string" && value !== "" ? { password: value } : {};
}

/** Whether a refusal is the server asking for the current password. */
export function isReauthenticationRequired(
  problem: { readonly code?: string | undefined } | undefined,
): boolean {
  return problem?.code === REAUTHENTICATION_REQUIRED;
}
