/**
 * Confirming an email address from its single-use link (AUTH-001; GAP-033).
 *
 * `pages/auth/verify-email.astro` is public and stays React-free. This module
 * takes the token out of the address bar at once, then only sets the status's
 * words and, for a link that cannot work, reveals the ways on.
 */

import { verifyEmail } from "../../../../../../packages/contracts/generated/auth-client.ts";

type Navigate = (path: string) => void;

const browserNavigate: Navigate = (path) => globalThis.location.assign(path);

const SPENT: Readonly<Record<string, string>> = {
  invalid_verification: "This link isn’t valid.",
  verification_expired: "This link has expired.",
  verification_replayed: "This link was already used.",
};

export async function mountEmailVerification(
  navigate: Navigate = browserNavigate,
): Promise<void> {
  const token = new URL(globalThis.location.href).searchParams.get("token");
  history.replaceState({}, "", "/auth/verify-email");
  const status = document.querySelector<HTMLElement>("#verification-status");
  const onward = document.querySelector<HTMLElement>("#verification-onward");
  if (!status || !onward) return;
  const result = token
    ? await verifyEmail(token).catch(() => undefined)
    : { ok: false, problem: { code: "invalid_verification" } } as const;
  if (result?.ok) {
    // A link opened in a browser other than the one that registered verifies
    // the address but not the password (SECA-01): the owner chooses one.
    status.textContent = result.value.status === "password-required"
      ? "Confirmed. Now choose a password…"
      : "Confirmed. Opening Kinship…";
    navigate(result.value.next);
    return;
  }
  const spent = result && SPENT[result.problem.code];
  status.textContent = spent ??
    "Kinship can’t be reached. Open the link from your email again in a moment.";
  onward.hidden = !spent;
  status.focus();
}
