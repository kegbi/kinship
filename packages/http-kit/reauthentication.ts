/**
 * Step-up re-authentication for the sensitive actions (REL-137).
 *
 * A session that began less than three hours ago has just authenticated:
 * signing in counts. A sensitive request on such a session proceeds without a
 * password. On an older session the request must carry the current password,
 * which the protected-session coordinator verifies through the one
 * password-verification path (and its throttle); on success it rotates the
 * session, so the next three hours need no password either, and this guard
 * sets the new cookie.
 *
 * What a caller learns is deliberately small and stable:
 *
 * - `403 reauthentication_required` is "send your current password" and, with
 *   a wrong one, "that password was not right". It is never a 401, so a
 *   browser can tell it from a session that ended (`401 session_invalid`).
 * - `429 authentication_rate_limited` carries `Retry-After`.
 *
 * A personal API token never reaches a guarded route: every one of them is
 * session-only in the route registry, and a token has no session to rotate.
 */

import type { Context } from "hono";
import type { ReauthenticationResult } from "../backend/modules/workspaces/public.ts";
import { clientAddress } from "./client_address.ts";
import { sessionCookie, sessionToken } from "./cookies.ts";
import { definedProblem, type ProblemDefinition } from "./problem.ts";
import {
  type ActorEnv,
  requireSession,
  type SessionCoordinator,
} from "./session.ts";
import type { BrowserSecurityPolicy } from "./security_policy.ts";

export type { ReauthenticationResult };

/** The coordinator, as far as a guarded route needs it. */
export interface Reauthenticator extends SessionCoordinator {
  reauthenticate(command: {
    readonly ipAddress: string;
    readonly password: string;
    readonly sessionToken: string;
    readonly userAgent?: string;
    readonly userId: string;
  }): Promise<ReauthenticationResult>;
}

/** What a guarded route is installed from. */
export interface ReauthenticationServices {
  readonly browserSecurity: BrowserSecurityPolicy;
  readonly protectedSessions: Reauthenticator;
}

/** The session is older than the grace and no password came with the request. */
export const REAUTHENTICATION_REQUIRED: ProblemDefinition = {
  code: "reauthentication_required",
  detail: "Enter your current password to continue.",
  status: 403,
  title: "Recent authentication required",
};

/** The password that came with the request was not the account's. */
export const REAUTHENTICATION_INCORRECT: ProblemDefinition = {
  code: "reauthentication_required",
  detail: "That password is incorrect. Check it and try again.",
  status: 403,
  title: "Recent authentication required",
};

export const REAUTHENTICATION_RATE_LIMITED: ProblemDefinition = {
  code: "authentication_rate_limited",
  detail: "Too many recent password attempts. Wait before trying again.",
  status: 429,
  title: "Try again later",
};

export const REAUTHENTICATION_UNAVAILABLE: ProblemDefinition = {
  code: "reauthentication_unavailable",
  detail: "Your password could not be checked right now. Nothing was changed.",
  status: 503,
  title: "Re-authentication unavailable",
};

const SESSION_ENDED: ProblemDefinition = {
  code: "session_invalid",
  detail: "The session or workspace access is no longer active.",
  status: 401,
  title: "Authentication required",
};

/** Every problem this guard answers, for the pinning suite. */
export const REAUTHENTICATION_PROBLEMS: readonly ProblemDefinition[] = [
  REAUTHENTICATION_INCORRECT,
  REAUTHENTICATION_RATE_LIMITED,
  REAUTHENTICATION_REQUIRED,
  REAUTHENTICATION_UNAVAILABLE,
];

/**
 * Rotates the request's session after some other path verified the password
 * (the lifecycle use cases verify their own), and sets the new cookie, so the
 * next three hours need no password (REL-137). Best effort: the action it
 * follows has already succeeded, so a failed rotation leaves the old session
 * in place, which still works.
 */
export async function rotateVerifiedSession(
  context: Context<ActorEnv>,
  services: {
    readonly browserSecurity: BrowserSecurityPolicy;
    readonly protectedSessions: {
      rotateSession(command: {
        readonly ipAddress: string;
        readonly sessionToken: string;
        readonly userAgent?: string;
        readonly userId: string;
      }): Promise<
        { readonly expiresAt: Date; readonly sessionToken: string } | undefined
      >;
    };
  },
  userId: string,
): Promise<void> {
  const token = sessionToken(
    context.req.header("Cookie"),
    services.browserSecurity,
  );
  if (!token) return;
  const userAgent = context.req.header("User-Agent")?.slice(0, 1_000);
  try {
    const rotated = await services.protectedSessions.rotateSession({
      ipAddress: clientAddress(context),
      sessionToken: token,
      ...(userAgent ? { userAgent } : {}),
      userId,
    });
    if (!rotated) return;
    context.header(
      "Set-Cookie",
      sessionCookie(
        services.browserSecurity,
        rotated.sessionToken,
        Math.max(
          1,
          Math.floor((rotated.expiresAt.getTime() - Date.now()) / 1_000),
        ),
      ),
      { append: true },
    );
  } catch {
    // The old session is still good; the next sensitive action asks again.
  }
}

/**
 * The refusal a sensitive request earns, or nothing when it may proceed.
 *
 * Within the grace nothing is verified, and a password that came anyway is
 * ignored. Past it the password is verified and the session rotated before
 * the caller's own work runs, so a refused password never reaches it.
 */
export async function requireRecentAuthentication(
  context: Context<ActorEnv>,
  services: ReauthenticationServices,
  password: string | undefined,
): Promise<Response | undefined> {
  const resolved = await requireSession(context);
  if (resolved instanceof Response) return resolved;
  if (resolved.session.recentlyAuthenticated) return undefined;
  if (password === undefined) {
    return definedProblem(context, REAUTHENTICATION_REQUIRED);
  }
  const token = sessionToken(
    context.req.header("Cookie"),
    services.browserSecurity,
  );
  if (!token) return definedProblem(context, SESSION_ENDED);
  const userAgent = context.req.header("User-Agent")?.slice(0, 1_000);
  let result: ReauthenticationResult;
  try {
    result = await services.protectedSessions.reauthenticate({
      ipAddress: clientAddress(context),
      password,
      sessionToken: token,
      ...(userAgent ? { userAgent } : {}),
      userId: resolved.userId,
    });
  } catch {
    return definedProblem(context, REAUTHENTICATION_UNAVAILABLE);
  }
  switch (result.status) {
    case "rotated":
      context.header(
        "Set-Cookie",
        sessionCookie(
          services.browserSecurity,
          result.sessionToken,
          Math.max(
            1,
            Math.floor((result.expiresAt.getTime() - Date.now()) / 1_000),
          ),
        ),
        { append: true },
      );
      return undefined;
    case "invalid":
      return definedProblem(context, REAUTHENTICATION_INCORRECT);
    case "rate-limited":
      context.header("Retry-After", String(result.retryAfterSeconds));
      return definedProblem(context, REAUTHENTICATION_RATE_LIMITED);
    case "session-ended":
      return definedProblem(context, SESSION_ENDED);
  }
}
