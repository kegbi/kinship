/**
 * The sign-in, second-factor, forgotten-password, and new-password forms
 * (AUTH-003; GAP-033).
 *
 * Their pages are public and stay React-free: each draws its form and, above
 * it, one `#auth-status`. This module reads the form, says in the status how
 * it went, and switches the button; it never builds an element.
 */

import {
  authenticateWorkspaceInvitation,
  completeMfa,
  completeWorkspaceInvitationMfa,
  requestPasswordReset,
  resetPassword,
  signIn,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { clearSessionCache } from "../../../lib/workspace-context.ts";
import { carryInvitation } from "../invitation/carry-invitation.ts";
import { codeProblem, say, signInProblem, UNREACHABLE } from "../status.ts";

type Navigate = (path: string) => void;

const browserNavigate: Navigate = (path) => globalThis.location.assign(path);

/** What an attempt came to: a page to go to, or something to say. */
type Outcome =
  | { readonly next: string }
  | { readonly done: string }
  | { readonly problem: string };

const statusOf = () => document.querySelector<HTMLElement>("#auth-status");

/**
 * Makes one attempt for each submission. The page draws its button disabled,
 * because a submission before this listener exists would fall through to a
 * native POST that the gateway answers 405 (FER-13); it is enabled here, and
 * again whenever an attempt has settled.
 */
function onSubmit(
  form: HTMLFormElement,
  busy: string,
  attempt: (data: FormData) => Promise<Outcome>,
  navigate: Navigate = browserNavigate,
): void {
  const status = statusOf();
  const button = form.querySelector<HTMLButtonElement>('[type="submit"]');
  if (!status || !button) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    button.disabled = true;
    say(status, "busy", busy);
    const outcome = await attempt(data).catch((): Outcome => ({
      problem: UNREACHABLE,
    }));
    if ("next" in outcome) navigate(outcome.next);
    else if ("done" in outcome) say(status, "done", outcome.done);
    else say(status, "problem", outcome.problem);
    button.disabled = false;
  });
  button.disabled = false;
}

const text = (data: FormData, name: string): string =>
  String(data.get(name) ?? "");

const emailIn = (data: FormData): string =>
  text(data, "email").trim().toLowerCase();

/**
 * An invitation that is being accepted by signing in: its token arrives in
 * the address's fragment, which is cleared at once, or was already handed to
 * the server and only its mark is left.
 */
function takeInvitation(): {
  readonly active: boolean;
  readonly token?: string;
} {
  const token = new URLSearchParams(globalThis.location.hash.slice(1)).get(
    "invite",
  );
  const marker = globalThis.location.hash === "#invitation";
  if (token || marker) {
    history.replaceState({}, "", globalThis.location.pathname);
  }
  return { active: Boolean(token) || marker, ...(token ? { token } : {}) };
}

/**
 * The "Keep me signed in" choice, carried across the page change to the
 * second-factor step (REL-136): the pending challenge stores no choice, so the
 * factor request sends it again. It lives for the one tab only, and storage
 * that is blocked simply loses it, which means the twelve-hour session.
 */
const REMEMBER_KEY = "kinship.signin.remember";

function remembered(ask: (storage: Storage) => unknown): unknown {
  try {
    return ask(sessionStorage);
  } catch {
    return undefined;
  }
}

export function mountSignIn(form: HTMLFormElement, navigate?: Navigate): void {
  let invitation = takeInvitation();
  // Accepting an invitation always starts the default session, so the choice
  // is not offered there.
  if (invitation.active) {
    form.querySelector(".remember-device")?.setAttribute("hidden", "");
  }
  if (invitation.token) {
    carryInvitation(
      `invite=${encodeURIComponent(invitation.token)}`,
      navigate,
    );
  }
  onSubmit(form, "Signing in…", async (data) => {
    const credentials = {
      email: emailIn(data),
      password: text(data, "password"),
    };
    // A ticked box is present in the form data, an empty one is not.
    const remember = data.has("remember");
    const result = invitation.active
      ? await authenticateWorkspaceInvitation({
        ...credentials,
        ...(invitation.token ? { token: invitation.token } : {}),
      })
      : await signIn({ ...credentials, remember });
    if (!result.ok) return { problem: signInProblem(result.problem) };
    const askingCode = result.value.status === "mfa-required";
    const accepting = invitation.active;
    invitation = { active: false };
    clearSessionCache();
    if (accepting) {
      return { next: askingCode ? "/auth/mfa#invitation" : "/invite/continue" };
    }
    if (askingCode) {
      remembered((kept) => kept.setItem(REMEMBER_KEY, remember ? "1" : "0"));
    }
    return { next: result.value.next };
  }, navigate);
}

export function mountMfa(form: HTMLFormElement, navigate?: Navigate): void {
  let invitation = takeInvitation();
  if (invitation.active) carryInvitation("invitation", navigate);
  onSubmit(form, "Checking the code…", async (data) => {
    const factor = text(data, "factor").trim();
    const choice = remembered((kept) => kept.getItem(REMEMBER_KEY));
    const result = invitation.active
      ? await completeWorkspaceInvitationMfa(factor)
      : await completeMfa(
        factor,
        undefined,
        choice === "1" ? true : choice === "0" ? false : undefined,
      );
    if (!result.ok) return { problem: codeProblem(result.problem) };
    const accepting = invitation.active;
    invitation = { active: false };
    remembered((kept) => kept.removeItem(REMEMBER_KEY));
    clearSessionCache();
    return { next: accepting ? "/invite/continue" : result.value.next };
  }, navigate);
}

export function mountRecovery(form: HTMLFormElement): void {
  onSubmit(form, "Sending…", async (data) => {
    const result = await requestPasswordReset(emailIn(data));
    // The answer never tells whether the address has an account.
    if (result.ok) {
      return {
        done:
          "If that address has an account, a link is on its way to it. If nothing comes, check the address and try again.",
      };
    }
    return {
      problem: result.problem.status === 400
        ? "That doesn’t look like an email address."
        : UNREACHABLE,
    };
  });
}

const LINK_SPENT = "This link doesn’t work any more.";

export function mountReset(form: HTMLFormElement, navigate?: Navigate): void {
  const token = new URL(globalThis.location.href).searchParams.get("token");
  history.replaceState({}, "", "/auth/reset-password");
  if (!token) {
    form.hidden = true;
    const status = statusOf();
    if (status) say(status, "problem", LINK_SPENT);
    return;
  }
  onSubmit(form, "Saving…", async (data) => {
    const password = text(data, "password");
    const result = await resetPassword(token, password);
    if (result.ok) return { next: result.value.next };
    return {
      problem: result.problem.status >= 500
        ? UNREACHABLE
        : password.length < 12
        ? "Use at least 12 characters."
        : LINK_SPENT,
    };
  }, navigate);
}
