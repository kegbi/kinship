/**
 * In-place sign-in for a session that ended under an open page (REL-138).
 *
 * Every island reaches the API through `fetch` — the generated client's one
 * `request`, and the few raw calls beside it — so this module wraps `fetch`
 * once, for the protected application layout only. A response that says the
 * session is gone (401 `session_invalid`) does not reach the feature. The
 * wrapper opens the page's one sign-in dialog, waits behind it with every
 * other request that failed the same way, and, once the member signs in,
 * sends the original request again exactly once. The feature continues as if
 * nothing had happened, so a form's state is never lost.
 *
 * What is deliberately not intercepted: a 403 (the member lacks permission),
 * any other 401 code — notably the step-up `reauthentication_required`, which
 * is a request to confirm identity, not an ended session — and the calls that
 * establish or end a session themselves, which the dialog and the shell make.
 * Cancelling the dialog hands each waiting request its original answer, so
 * the feature shows the error state it already had.
 *
 * Only the same member's session is continued. If a different member signs
 * in, nothing is replayed — their cookie must never carry the previous
 * member's request — and the page reloads into the new session.
 *
 * The dialog's state is the pure reducer in `session-dialog-state.ts`; this
 * module owns the queue (one promise every waiting request shares) and the
 * network calls, and the React dialog (`session-dialog.tsx`) only reads
 * `sessionDialog` and calls its actions.
 */

import {
  completeMfa,
  getSession,
  type ProblemDetails,
  signIn,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  mfaProblemMessage,
  signInProblemMessage,
} from "../auth/credentials/auth-forms.ts";
import {
  closedDialog,
  type DialogEvent,
  type DialogState,
  sessionDialogReducer,
} from "./session-dialog-state.ts";

/** What the sign-in call takes; the one place a new field is added. */
export type SessionCredentials = Pick<
  Parameters<typeof signIn>[0],
  "email" | "password"
>;

export interface SessionRecoveryOptions {
  /** Loads and mounts the dialog the first time it is needed. */
  readonly loadDialog: () => Promise<unknown>;
  /** Reloads the page into a different member's session. */
  readonly reload?: () => void;
  /** The member the page was opened for. */
  readonly userId: string;
  /** The workspace the page works in, kept when signing in again. */
  readonly workspaceId?: string | undefined;
}

/** Calls that start, check, or end a session answer for themselves. */
const OWN_SESSION_CALLS = [
  "/api/v1/application-entry",
  "/api/v1/mfa-challenges",
  "/api/v1/session",
  "/api/v1/sign-out",
];

const SESSION_ENDED_CODE = "session_invalid";

type Listener = () => void;

interface Recovery {
  /** The page's `fetch` as the page left it, called with the window as `this`. */
  readonly baseFetch: typeof fetch;
  /** Set once the member cancels; background reads then stay quiet. */
  quiet: boolean;
  /** The address last submitted, offered again if the form comes back. */
  email: string;
  /** Counts sign-ins, so a 401 that predates one replays without asking. */
  epoch: number;
  readonly options: SessionRecoveryOptions;
  /** What stop puts back: the exact original `fetch`. */
  readonly original: typeof fetch;
  /** The one question every waiting request shares: did the member sign in. */
  pending: ((signedIn: boolean) => void) | undefined;
  asking: Promise<boolean> | undefined;
  wrapper: typeof fetch;
}

let state: DialogState = closedDialog;
const listeners = new Set<Listener>();
let active: Recovery | undefined;

function dispatch(event: DialogEvent): void {
  const next = sessionDialogReducer(state, event);
  if (next === state) return;
  state = next;
  for (const listener of [...listeners]) listener();
}

function urlOf(input: RequestInfo | URL): URL {
  const raw = input instanceof Request ? input.url : String(input);
  return new URL(raw, globalThis.location.href);
}

function sessionEndedUrl(url: URL): boolean {
  return url.origin === globalThis.location.origin &&
    url.pathname.startsWith("/api/v1/") &&
    !OWN_SESSION_CALLS.some((own) => url.pathname.startsWith(own));
}

async function sessionEnded(
  input: RequestInfo | URL,
  response: Response,
): Promise<boolean> {
  if (response.status !== 401 || !sessionEndedUrl(urlOf(input))) return false;
  try {
    const problem = await response.clone().json() as Partial<ProblemDetails>;
    return problem.code === SESSION_ENDED_CODE;
  } catch {
    return false;
  }
}

/** Opens the dialog if it is not open, and answers whether the member signed in. */
function askToSignIn(recovery: Recovery): Promise<boolean> {
  if (recovery.asking) return recovery.asking;
  const asking = new Promise<boolean>((resolve) => {
    recovery.pending = resolve;
  });
  recovery.asking = asking;
  recovery.quiet = false;
  dispatch({ type: "lost" });
  recovery.options.loadDialog().catch(() => settle(recovery, false));
  return asking;
}

function settle(recovery: Recovery, signedIn: boolean): void {
  const resolve = recovery.pending;
  recovery.pending = undefined;
  recovery.asking = undefined;
  if (signedIn) recovery.epoch += 1;
  // After a cancel only a member's own write asks again; a poll must not.
  recovery.quiet = !signedIn;
  if (!signedIn) dispatch({ type: "cancel" });
  resolve?.(signedIn);
}

/** `promise`, or the abort reason as soon as `signal` aborts. */
function untilAborted<T>(
  promise: Promise<T>,
  signal: AbortSignal | null | undefined,
): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() =>
      signal.removeEventListener("abort", abort)
    );
  });
}

function wrap(recovery: Recovery): typeof fetch {
  return async (input, init) => {
    const method =
      (init?.method ?? (input instanceof Request ? input.method : "GET"))
        .toUpperCase();
    const signal = init?.signal ??
      (input instanceof Request ? input.signal : undefined);
    // A request body that is a `Request` is single-use: keep a copy to replay.
    const replay = input instanceof Request ? input.clone() : input;
    const startedAt = recovery.epoch;
    const response = await recovery.baseFetch(input, init);
    if (!await sessionEnded(input, response)) return response;
    // The member already signed in again while this request was in flight.
    if (recovery.epoch === startedAt) {
      const background = method === "GET" || method === "HEAD";
      if (background && recovery.quiet && !recovery.asking) return response;
      if (!await untilAborted(askToSignIn(recovery), signal)) return response;
    }
    return await recovery.baseFetch(replay, init);
  };
}

/** The answer of a sign-in step that did not need the dialog's reducer. */
async function confirmMember(recovery: Recovery): Promise<void> {
  const answer = await getSession().catch(() => undefined);
  if (!answer?.ok) {
    dispatch({
      message: "Signed in, but your session could not be confirmed. Try again.",
      type: "rejected",
    });
    return;
  }
  if (answer.value.principal.userId !== recovery.options.userId) {
    dispatch({ type: "different-member" });
    // Never replay into another member's session; the page restarts for them.
    (recovery.options.reload ?? (() => globalThis.location.reload()))();
    return;
  }
  dispatch({ type: "signed-in" });
  settle(recovery, true);
}

const UNAVAILABLE = "Sign-in is temporarily unavailable. Please try again.";

export const sessionDialog = {
  /** Closes the dialog; each waiting request keeps its original answer. */
  cancel(): void {
    if (!active || !["credentials", "mfa"].includes(state.phase)) return;
    settle(active, false);
  },
  /** The address last submitted, so a refused attempt keeps it. */
  getEmail: (): string => active?.email ?? "",
  getState: (): DialogState => state,
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  async submitCredentials(credentials: SessionCredentials): Promise<void> {
    const recovery = active;
    if (!recovery || state.phase !== "credentials") return;
    dispatch({ type: "submit-credentials" });
    recovery.email = credentials.email;
    const result = await signIn({
      ...credentials,
      // The sign-in form keeps the device signed in by default (REL-136), and
      // a member signing back in mid-task chose that page, so this does too.
      remember: true,
      ...(recovery.options.workspaceId
        ? { workspaceId: recovery.options.workspaceId }
        : {}),
    }).catch(() => undefined);
    if (!result) {
      dispatch({ message: UNAVAILABLE, type: "rejected" });
    } else if (!result.ok) {
      dispatch({
        message: result.problem.status >= 500
          ? UNAVAILABLE
          : signInProblemMessage(result.problem),
        type: "rejected",
      });
    } else if (result.value.status === "mfa-required") {
      dispatch({ type: "mfa-required" });
    } else {
      await confirmMember(recovery);
    }
  },
  async submitMfa(factor: string): Promise<void> {
    const recovery = active;
    if (!recovery || state.phase !== "mfa") return;
    dispatch({ type: "submit-mfa" });
    const result = await completeMfa(
      factor.trim(),
      recovery.options.workspaceId,
      true,
    ).catch(() => undefined);
    if (!result) {
      dispatch({ message: UNAVAILABLE, type: "rejected" });
    } else if (result.ok) {
      await confirmMember(recovery);
    } else if (result.problem.code === "mfa_challenge_expired") {
      dispatch({
        message: "This challenge expired. Sign in again to get a new one.",
        type: "restart",
      });
    } else {
      dispatch({
        message: result.problem.status >= 500
          ? UNAVAILABLE
          : mfaProblemMessage(result.problem),
        type: "rejected",
      });
    }
  },
};

/**
 * Starts recovering ended sessions on this page, and answers the function
 * that stops it and puts the original `fetch` back. A second call while one
 * is active keeps the first.
 */
export function installSessionRecovery(
  options: SessionRecoveryOptions,
): () => void {
  if (active) return () => undefined;
  const original = globalThis.fetch;
  const recovery: Recovery = {
    asking: undefined,
    // A native `fetch` throws "Illegal invocation" unless `this` is the window.
    baseFetch: (input, init) => original.call(globalThis, input, init),
    email: "",
    epoch: 0,
    options,
    original,
    pending: undefined,
    quiet: false,
    wrapper: original,
  };
  recovery.wrapper = wrap(recovery);
  globalThis.fetch = recovery.wrapper;
  active = recovery;
  return () => {
    if (active !== recovery) return;
    if (globalThis.fetch === recovery.wrapper) {
      globalThis.fetch = recovery.original;
    }
    settle(recovery, false);
    // Whatever phase it was in, a stopped recovery leaves no dialog behind.
    state = closedDialog;
    for (const listener of [...listeners]) listener();
    active = undefined;
  };
}
