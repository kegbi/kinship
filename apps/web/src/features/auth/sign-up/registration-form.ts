/**
 * The sign-up form (AUTH-001, AUTH-002; GAP-033).
 *
 * `pages/auth/sign-up.astro` is a public page and stays React-free: it draws
 * the form, and what follows it as `<template>`s. This module only toggles
 * and removes what the page drew, sets text, and clones those templates; it
 * never builds an element. An invitation (`#invite=`) turns the page into the
 * invited person's version before they can submit.
 */

import {
  register,
  registerInvitedIdentity,
  retryInvitedVerificationDelivery,
  retryVerificationDelivery,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { ProblemDetails } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { cloneTemplate } from "../../shell/templates.ts";
import { carryInvitation } from "../invitation/carry-invitation.ts";
import { say, UNREACHABLE } from "../status.ts";

/** Said once the email with the link is on its way. */
export const REGISTRATION_SENT_TEMPLATE_ID = "registration-sent-template";

/** Said when there is an account, but its email did not go out. */
export const REGISTRATION_DELAYED_TEMPLATE_ID = "registration-delayed-template";

/** Takes the workspace out: the invited person joins one that exists. */
function presentInvitation(form: HTMLFormElement, token: string): void {
  history.replaceState({}, "", "/auth/sign-up");
  carryInvitation(`invite=${encodeURIComponent(token)}`);
  form.querySelector("#workspace-field")?.remove();
  document.querySelector("#signup-invited")?.removeAttribute("hidden");
}

/**
 * Marks the fields the server refused. The page has a sentence for each; the
 * server's own are written for a program.
 */
function markFields(form: HTMLFormElement, refused: readonly string[]): void {
  for (const field of form.querySelectorAll<HTMLInputElement>("[name]")) {
    field.setAttribute("aria-invalid", String(refused.includes(field.name)));
  }
  for (const note of form.querySelectorAll<HTMLElement>("[data-problem-of]")) {
    note.hidden = !refused.includes(note.dataset.problemOf!);
  }
}

/** There is no "already registered" (SECA-02): the API never says so. */
function refusal(problem: ProblemDetails): string {
  if (problem.errors) return "Nothing was created yet. Check what is marked.";
  if (problem.status >= 500) {
    return "Nothing was created. Try again in a moment.";
  }
  return problem.status === 429
    ? "Too many tries. Wait a few minutes, then try again."
    : problem.detail;
}

export function mountRegistrationForm(form: HTMLFormElement): void {
  const heading = document.querySelector<HTMLElement>("#signup-heading");
  const status = document.querySelector<HTMLElement>("#registration-status");
  const button = form.querySelector<HTMLButtonElement>('[type="submit"]');
  if (!heading || !status || !button) return;
  const inviteToken = new URLSearchParams(globalThis.location.hash.slice(1))
    .get("invite") ?? undefined;
  if (inviteToken) presentInvitation(form, inviteToken);

  /** The form has done its work: the page says what comes next instead. */
  const goOn = (title: string, template: string, email: string): void => {
    form.hidden = true;
    heading.textContent = title;
    status.className = "sign-status";
    status.replaceChildren(cloneTemplate(template)!);
    status.querySelector("b")!.textContent = email;
    status.focus();
  };

  const sent = (email: string): void =>
    goOn("Check your email", REGISTRATION_SENT_TEMPLATE_ID, email);

  const delayed = (email: string): void => {
    goOn("Almost there", REGISTRATION_DELAYED_TEMPLATE_ID, email);
    const again = status.querySelector("button")!;
    again.addEventListener("click", async () => {
      again.disabled = true;
      const delivery = await (inviteToken
        ? retryInvitedVerificationDelivery()
        : retryVerificationDelivery(email)).catch(() =>
          undefined
        );
      if (delivery?.ok) {
        sent(email);
        return;
      }
      again.disabled = false;
      status.querySelector("p")!.textContent =
        "It still didn’t go out. Try again in a moment.";
    });
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? "");
    const email = text("email").trim().toLowerCase();
    const person = {
      email,
      firstName: text("firstName"),
      lastName: text("lastName"),
      password: text("password"),
    };
    button.disabled = true;
    markFields(form, []);
    say(status, "busy", "Creating your account…");
    const result = await (inviteToken
      ? registerInvitedIdentity({ ...person, token: inviteToken })
      : register({ ...person, workspaceName: text("workspaceName") }))
      .catch(() =>
        undefined
      );
    if (result?.ok) {
      sent(email);
      return;
    }
    if (
      result?.problem.code === "verification_delivery_failed" ||
      result?.problem.code === "invitation_verification_delivery_failed"
    ) {
      // The account exists, so the form is never sent a second time.
      delayed(email);
      return;
    }
    markFields(form, Object.keys(result?.problem.errors ?? {}));
    say(status, "problem", result ? refusal(result.problem) : UNREACHABLE);
    button.disabled = false;
  });
  // The page draws the button disabled: a submission before this listener
  // exists would fall through to a native POST the gateway answers 405
  // (FER-13).
  button.disabled = false;
}
