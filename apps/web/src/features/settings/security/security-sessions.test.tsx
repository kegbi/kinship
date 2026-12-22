// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MemberSession } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiAnswer,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { SecuritySessions } from "./security-sessions.tsx";

const LIST = "GET /api/v1/settings/sessions";
const END = "DELETE /api/v1/settings/sessions/:id";
const now = new Date().toISOString();
const session = (id: string, userAgent: string): MemberSession => ({
  createdAt: now,
  current: id === "here",
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  id,
  lastSeenAt: now,
  userAgent,
});
const sessions = [
  session("here", "Windows Firefox"),
  session("phone", "iPhone Safari"),
  session("laptop", "Macintosh Chrome"),
];
const listed = jsonResponse({ sessions, status: "ready" });
const ended = (current = false) => jsonResponse({ current, status: "revoked" });

const user = userEvent.setup();
const navigate = vi.fn();
const press = (name: string) =>
  user.click(screen.getByRole("button", { name }));
const signedIn = () =>
  within(screen.getByRole("list")).getAllByRole("button")
    .map((button) => button.getAttribute("aria-label"));

async function open(end: ApiAnswer | readonly ApiAnswer[]) {
  const api = stubApi({
    [END]: end,
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    [LIST]: listed,
  });
  await renderIsland(<SecuritySessions navigate={navigate} />);
  await screen.findByRole("list");
  return () =>
    api.requests().filter(({ method }) => method === "DELETE")
      .map(({ params }) => params.id);
}

afterEach(() => void navigate.mockClear());

describe("sessions", () => {
  it("signs one browser out and leaves the others", async () => {
    const asked = await open(ended());
    await expectNoAxeViolations();
    expect(screen.getAllByText(/until/)).toHaveLength(sessions.length);
    await press("Sign out Safari on iPhone");
    await waitFor(() =>
      expect(signedIn()).toEqual([
        "Sign out Firefox on Windows, this one",
        "Sign out Chrome on Mac",
      ])
    );
    expect(asked()).toEqual(["phone"]);
    expect(document.activeElement)
      .toBe(screen.getByRole("button", { name: "Sign out Chrome on Mac" }));
  });

  it("signs out everywhere else, also where that is done already", async () => {
    const asked = await open([
      problemResponse(404, { code: "session_stale" }),
      ended(),
    ]);
    await press("Sign out everywhere else");
    await waitFor(() =>
      expect(signedIn()).toEqual(["Sign out Firefox on Windows, this one"])
    );
    expect(asked()).toEqual(["phone", "laptop"]);
    expect(screen.queryByRole("button", { name: "Sign out everywhere else" }))
      .toBeNull();
  });

  it("leaves the page when this one is signed out", async () => {
    await open(ended(true));
    await press("Sign out Firefox on Windows, this one");
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/auth/sign-in"));
  });

  it("says when a browser is still signed in", async () => {
    await open([unreachable, ended()]);
    await press("Sign out Safari on iPhone");
    await screen.findByRole("alert");
    expect(signedIn()).toHaveLength(3);
    await press("Sign out Safari on iPhone");
    await waitFor(() => expect(signedIn()).toHaveLength(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reads the sessions again when they did not load", async () => {
    stubApi({
      "GET /api/v1/session": jsonResponse(workspaceSession()),
      [LIST]: [unreachable, listed],
    });
    await renderIsland(<SecuritySessions navigate={navigate} />);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("list");
  });
});
