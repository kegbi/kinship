// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished } from "vitest";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../testing/api.ts";
import { adoptMount, drawShell } from "../../testing/render.tsx";
import { mountSessionDialog } from "./mount.tsx";
import { installSessionRecovery } from "./session-recovery.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const NOTES = "GET /api/v1/notes";
const SIGN_IN = "POST /api/v1/sessions";
const CODE = "POST /api/v1/mfa-challenges";
const SESSION = "GET /api/v1/session";

const ended = () => problemResponse(401, { code: "session_invalid" });
const signedIn = () => jsonResponse({ next: "/app", status: "authenticated" });
const codeNeeded = () =>
  jsonResponse({ next: "/auth/mfa", status: "mfa-required" }, 202);

/** A page with a half-written note whose session ends under a request. */
async function lose(routes: ApiRoutes) {
  drawShell(
    `<input aria-label="Note" value="half a note"><div data-session-dialog-root></div>`,
  );
  const api = stubApi({
    [SESSION]: jsonResponse({
      principal: { userId: USER },
      status: "authenticated",
    }),
    ...routes,
  });
  adoptMount(mountSessionDialog());
  onTestFinished(installSessionRecovery({
    loadDialog: () => Promise.resolve(),
    userId: USER,
  }));
  screen.getByLabelText("Note").focus();
  const request = fetch("/api/v1/notes");
  await screen.findByRole("dialog", { name: "Sign in again" });
  await waitFor(() => expect(document.activeElement).toBe(field("Email")));
  return { api, request };
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));

async function signIn(): Promise<void> {
  await userEvent.clear(field("Email"));
  await userEvent.type(field("Email"), "jane@example.test");
  await userEvent.type(field("Password"), "secret");
  await press("Sign in");
}

describe("REL-138 signing in again over an open page", () => {
  it("goes on with the request and gives the page back as it was", async () => {
    const { api, request } = await lose({
      [NOTES]: [ended(), jsonResponse({ saved: true })],
      [SIGN_IN]: signedIn(),
    });
    await expectNoAxeViolations(screen.getByRole("dialog"));
    await signIn();
    expect(await (await request).json()).toEqual({ saved: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.bodies()).toMatchObject([
      { email: "jane@example.test", password: "secret" },
    ]);
    expect(field("Note").value).toBe("half a note");
    await waitFor(() => expect(document.activeElement).toBe(field("Note")));
  });

  it("asks for the code, and starts over when that took too long", async () => {
    await lose({
      [CODE]: problemResponse(401, { code: "mfa_challenge_expired" }),
      [NOTES]: ended(),
      [SIGN_IN]: codeNeeded(),
    });
    await signIn();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.queryByLabelText(/^Code/))
    );
    await userEvent.keyboard("123456{Enter}");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(field("Email").value).toBe("jane@example.test");
  });

  it("says what was refused and puts the cursor back into the password", async () => {
    await lose({
      [NOTES]: ended(),
      [SIGN_IN]: problemResponse(401, { code: "invalid_credentials" }),
    });
    await signIn();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(field("Email").value).toBe("jane@example.test");
    expect(document.activeElement).toBe(field("Password"));
  });

  it("leaves the request its first answer when it is cancelled", async () => {
    const { request } = await lose({ [NOTES]: ended() });
    await press("Cancel");
    expect((await request).status).toBe(401);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
