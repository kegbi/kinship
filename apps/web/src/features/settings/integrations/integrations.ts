/** The words the integrations page says about a connection. */

import type {
  DavSubscription,
  ProblemDetails,
} from "../../../../../../packages/contracts/generated/auth-client.ts";

/** Why the last sync did not bring everything in; nothing when it did. */
export function syncProblem(connection: DavSubscription): string | undefined {
  switch (connection.lastOutcome) {
    case "auth-failure":
      return "The user name or password was refused. Turn this off and add it again with the right one.";
    case "conflict":
      return "Things changed there while they were being read. Sync again.";
    case "partial":
      return "Not everything came in. Sync again.";
    default:
      return undefined;
  }
}

/** Nothing came back, so nobody knows whether it happened. */
const LOST =
  "The connection dropped before the answer came, so it may be done already. Reload the page to see.";

/** Why a connection was not added, as far as known. */
export function addProblem(problem: ProblemDetails | undefined): string {
  if (!problem) return LOST;
  return problem.status === 400
    ? "This address can’t be used. It has to start with https:// and be open to the internet."
    : "The connection wasn’t added. Try again.";
}

/** Why something asked of a connection did not happen, as far as known. */
export function connectionProblem(
  problem: ProblemDetails | undefined,
): string {
  if (!problem) return LOST;
  return problem.code === "integration_busy"
    ? "It is already syncing. Try again in a moment."
    : "That didn’t work. Try again.";
}
