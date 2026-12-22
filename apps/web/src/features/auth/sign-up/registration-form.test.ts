// @vitest-environment happy-dom

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { element } from "../../../testing/render.tsx";
import { drawPage, fill } from "../auth-pages.test-helper.ts";
import { mountRegistrationForm } from "./registration-form.ts";

const REGISTER = "POST /api/v1/registrations";
const REGISTER_INVITED = "POST /api/v1/workspace-invitations/register";
const RESEND = "POST /api/v1/email-verification-deliveries";
const RESEND_INVITED =
  "POST /api/v1/workspace-invitations/verification-delivery";

const accepted = () => jsonResponse({ status: "verification-required" }, 202);
const notSent = (code: string) => problemResponse(503, { code });

const status = () => screen.getByRole("status");
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

/** The sign-up page, filled in, with its script running. */
function open(invitation = ""): void {
  history.replaceState({}, "", `/auth/sign-up${invitation}`);
  drawPage("auth/sign-up");
  expect(button("Create account").disabled).toBe(true);
  mountRegistrationForm(element<HTMLFormElement>("form"));
  fill(screen.getByLabelText("First name"), "Jane");
  fill(screen.getByLabelText(/^Last name/), "Doe");
  fill(screen.getByLabelText("Email"), " Jane@Example.test ");
  fill(screen.getByLabelText("Password"), "a long enough password");
}

const submit = () => fireEvent.submit(element("form"));

const person = {
  email: "jane@example.test",
  firstName: "Jane",
  lastName: "Doe",
  password: "a long enough password",
};

beforeEach(() => history.replaceState({}, "", "/"));

describe("AUTH-001 creating an account", () => {
  it("sends what was typed, then points to the email instead of the form", async () => {
    const api = stubApi({ [REGISTER]: accepted() });
    open();
    fill(screen.getByLabelText("Workspace name"), "Home");
    submit();
    await waitFor(() => expect(heading()).toBe("Check your email"));
    expect(api.bodies()).toEqual([{ ...person, workspaceName: "Home" }]);
    expect(status().textContent).toContain("jane@example.test");
    expect(document.activeElement).toBe(status());
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("marks what the server refused and keeps the form", async () => {
    stubApi({
      [REGISTER]: problemResponse(400, {
        code: "validation_failed",
        errors: { email: "Invalid email" },
      }),
    });
    open();
    submit();
    const email = screen.getByLabelText("Email");
    await waitFor(() =>
      expect(email.getAttribute("aria-invalid")).toBe("true")
    );
    expect(element(`#${email.getAttribute("aria-errormessage")}`).hidden)
      .toBe(false);
    expect(screen.getByLabelText("First name").getAttribute("aria-invalid"))
      .toBe("false");
    expect(document.activeElement).toBe(status());
    expect(button("Create account").disabled).toBe(false);
  });

  it("can be tried again when nothing answered", async () => {
    stubApi({ [REGISTER]: [unreachable, accepted()] });
    open();
    submit();
    await waitFor(() => expect(button("Create account").disabled).toBe(false));
    expect(status().textContent).not.toBe("");
    submit();
    await waitFor(() => expect(heading()).toBe("Check your email"));
  });

  it("sends the email again when only that failed, never the form", async () => {
    const api = stubApi({
      [REGISTER]: notSent("verification_delivery_failed"),
      [RESEND]: [unreachable, jsonResponse({ status: "accepted" }, 202)],
    });
    open();
    submit();
    const again = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Send it again",
    });
    expect(screen.queryByLabelText("Email")?.closest("[hidden]")).toBeTruthy();
    fireEvent.click(again);
    await waitFor(() => expect(again.disabled).toBe(false));
    fireEvent.click(again);
    await waitFor(() => expect(heading()).toBe("Check your email"));
    expect(api.calls()).toEqual([REGISTER, RESEND, RESEND]);
    expect(api.bodies().at(-1)).toEqual({ email: "jane@example.test" });
  });
});

describe("AUTH-002 creating an account from an invitation", () => {
  it("asks for no workspace and sends the token, which leaves the address", async () => {
    const api = stubApi({
      [REGISTER_INVITED]: notSent("invitation_verification_delivery_failed"),
      [RESEND_INVITED]: jsonResponse({ status: "accepted" }, 202),
    });
    const go = vi.spyOn(location, "assign").mockImplementation(() => undefined);
    open("#invite=private-token");
    expect(location.hash).toBe("");
    // Whoever has an account after all takes the invitation along.
    fireEvent.click(screen.getByRole("link", { name: "Sign in" }));
    expect(go).toHaveBeenCalledWith("/auth/sign-in#invite=private-token");
    expect(screen.queryByLabelText("Workspace name")).toBeNull();
    submit();
    fireEvent.click(
      await screen.findByRole("button", { name: "Send it again" }),
    );
    await waitFor(() => expect(heading()).toBe("Check your email"));
    expect(api.calls()).toEqual([REGISTER_INVITED, RESEND_INVITED]);
    expect(api.bodies()[0]).toEqual({ ...person, token: "private-token" });
  });
});
