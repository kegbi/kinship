/**
 * How somebody proves who they are, and how a session is kept.
 *
 * Every result here carries an optional `auditUserId` beside its status. That
 * is not the caller's business and never reaches a response: it is how a
 * refusal that must tell the caller nothing can still be written into the
 * audit history against the right person.
 *
 * `entryCredentialVersion` is the other subtlety. A session is bound to the
 * exact credential state it was issued against, so changing a password or a
 * factor invalidates what was issued before it, and the exact text is compared
 * rather than a re-rendered timestamp — a version that was re-formatted on the
 * way through would compare unequal to itself.
 */

import type { IdentityTransaction } from "./context.ts";

/** What the request itself said about where it came from. */
export interface AuthenticationClient {
  readonly ipAddress?: string;
  readonly userAgent?: string;
}

/** The credential state a session was issued against, exactly as issued. */
export type ExactCredentialVersion = string;

export type PasswordAuthenticationResult =
  | { readonly auditUserId?: string; readonly status: "invalid" }
  | {
    readonly challengeToken: string;
    readonly credentialVersion: Date | null;
    readonly entryCredentialVersion: ExactCredentialVersion;
    readonly status: "mfa-required";
    readonly userId: string;
  }
  | {
    readonly credentialVersion: Date | null;
    readonly entryCredentialVersion: ExactCredentialVersion;
    readonly status: "verified";
    readonly userId: string;
  };

export type MfaAuthenticationResult =
  | { readonly auditUserId?: string; readonly status: "expired" }
  | { readonly auditUserId?: string; readonly status: "invalid" }
  | {
    readonly auditUserId?: string;
    readonly retryAfterSeconds: number;
    readonly status: "rate-limited";
  }
  | {
    readonly credentialVersion: Date | null;
    readonly entryCredentialVersion: ExactCredentialVersion;
    readonly status: "verified";
    readonly userId: string;
  };

export interface AuthenticatedSession {
  readonly expiresAt: Date;
  readonly token: string;
}

/**
 * Who a session token belongs to, and what is known of the session itself.
 *
 * `expiresAt` is the expiry after this read, so a remembered session that this
 * very read slid reports the new one with `renewed` true, and the transport
 * re-issues the cookie with the matching lifetime (REL-136). `remembered` is
 * derived from the row, not stored: see `isRememberedSession`.
 */
export interface SessionPrincipal {
  readonly createdAt: Date;
  /** The user's own first and last name; absent when both are empty. */
  readonly displayName?: string;
  readonly expiresAt: Date;
  readonly remembered: boolean;
  readonly renewed: boolean;
  readonly userId: string;
}

export interface IdentityAuthenticationFacade {
  authenticationSubjectForMfa(challengeToken: string): Promise<string>;
  resolveAuthenticationAuditUser(command: {
    readonly scope: "mfa" | "password";
    readonly subject: string;
  }): Promise<string | undefined>;
  authenticatePassword(
    command: AuthenticationClient & {
      readonly email: string;
      readonly password: string;
    },
  ): Promise<PasswordAuthenticationResult>;
  completeMfa(command: {
    readonly challengeToken: string;
    readonly factor: string;
    readonly transaction: IdentityTransaction;
  }): Promise<MfaAuthenticationResult>;
  issueSession(
    command: AuthenticationClient & {
      readonly credentialVersion?: Date | null;
      readonly previousToken?: string;
      /** Keep this device signed in for fourteen days, sliding (REL-136). */
      readonly remember?: boolean;
      readonly transaction: IdentityTransaction;
      readonly userId: string;
    },
  ): Promise<AuthenticatedSession>;
  /**
   * Replaces the live session a token names with a new one created now, for
   * the same user and in the same mode (remembered or not), and revokes the
   * old one (REL-137). Nothing changes, and nothing is returned, when the
   * token names no live session of that user.
   */
  rotateSession(
    command: AuthenticationClient & {
      readonly token: string;
      readonly transaction: IdentityTransaction;
      readonly userId: string;
    },
  ): Promise<AuthenticatedSession | undefined>;
  /**
   * Whether a password is the active account's own. The account row is held
   * `for no key update` until the transaction ends, as every other
   * re-authentication does, so a password change cannot interleave.
   */
  verifyPassword(command: {
    readonly password: string;
    readonly transaction: IdentityTransaction;
    readonly userId: string;
  }): Promise<boolean>;
  assertSessionPostcondition(command: {
    readonly expiresAt: Date;
    readonly token: string;
    readonly transaction: IdentityTransaction;
    readonly userId: string;
  }): Promise<void>;
  /**
   * The principal behind an authenticated session token, or nobody. It runs
   * on the caller's connection when one is given, and opens no transaction.
   */
  resolveSession(
    token: string,
    connection?: IdentityTransaction,
  ): Promise<SessionPrincipal | undefined>;
  /**
   * Ends the active session a token names: true when one was ended, false
   * when the token names no active session — already revoked, expired, or
   * never issued (SECA-07). Only an outage throws.
   */
  revokeSession(command: {
    readonly token: string;
    readonly transaction: IdentityTransaction;
  }): Promise<boolean>;
}
