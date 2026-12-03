// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, problemResponse } from "../../testing/api.ts";
import { adoptMount, drawShell } from "../../testing/render.tsx";
import { mountSessionDialog } from "./mount.tsx";
import { installSessionRecovery } from "./session-recovery.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const stops: Array<() => void> = [];

function start(answer: (path: string, count: number) => Response) {
  drawShell(
    `<form id="draft"><input name="note"></form><div data-session-dialog-root></div>`,
  );
  const seen: Record<string, number> = {};
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://kinship.test").pathname;
      seen[path] = (seen[path] ?? 0) + 1;
      return Promise.resolve(answer(path, seen[path]));
    }),
  );
  stops.push(adoptMount(mountSessionDialog()));
  stops.push(installSessionRecovery({
    loadDialog: () => Promise.resolve(),
    userId: USER,
  }));
  return seen;
}

const ended = () => problemResponse(401, { code: "session_invalid" });

afterEach(() => {
  for (const stop of stops.splice(0).reverse()) stop();
  vi.unstubAllGlobals();
});

describe("session dialog", () => {
  it("announces why it opened, traps focus, and continues the request after sign-in", async () => {
    const seen = start((path, count) => {
      if (path === "/api/v1/notes") {
        return count === 1 ? ended() : jsonResponse({ saved: true });
      }
      if (path === "/api/v1/sessions") {
        return jsonResponse({
          member: { id: "m", role: "owner" },
          next: "/app",
          status: "authenticated",
          workspace: { id: "w", name: "Home" },
        });
      }
      return jsonResponse({
        principal: { userId: USER },
        status: "authenticated",
      });
    });
    const draft = document.querySelector<HTMLInputElement>("[name=note]")!;
    draft.value = "typed but unsaved";
    const saved = fetch("/api/v1/notes").then((response) => response.json());
    const dialog = await screen.findByRole("dialog", { name: "Sign in again" });
    const description = document.getElementById(
      dialog.getAttribute("aria-describedby")!,
    );
    expect(description?.textContent).toBe(
      "Your session ended — sign in to continue",
    );
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true)
    );
    await userEvent.type(
      screen.getByLabelText("Email address"),
      "ada@example.test",
    );
    await userEvent.type(screen.getByLabelText("Password"), "secret");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Sign in" }),
    );
    expect(await saved).toEqual({ saved: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(seen["/api/v1/notes"]).toBe(2);
    expect(draft.value).toBe("typed but unsaved");
  });

  it("asks for the second factor, and Cancel hands the request its original error", async () => {
    start((path) =>
      path === "/api/v1/notes"
        ? ended()
        : jsonResponse({ next: "/auth/mfa", status: "mfa-required" })
    );
    const failed = fetch("/api/v1/notes");
    const dialog = await screen.findByRole("dialog", { name: "Sign in again" });
    await userEvent.type(screen.getByLabelText("Password"), "secret");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Sign in" }),
    );
    expect(await screen.findByLabelText("Authenticator or recovery code"))
      .toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );
    expect((await failed).status).toBe(401);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a refusal in an alert and stays open", async () => {
    start((path) =>
      path === "/api/v1/notes"
        ? ended()
        : problemResponse(401, { code: "invalid_credentials" })
    );
    void fetch("/api/v1/notes");
    await screen.findByRole("dialog", { name: "Sign in again" });
    await userEvent.type(
      screen.getByLabelText("Email address"),
      "ada@example.test",
    );
    await userEvent.type(screen.getByLabelText("Password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The email address or password is incorrect.",
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    // A refused attempt keeps the address the member typed.
    expect(
      (screen.getByLabelText("Email address") as HTMLInputElement).value,
    ).toBe("ada@example.test");
  });
});
