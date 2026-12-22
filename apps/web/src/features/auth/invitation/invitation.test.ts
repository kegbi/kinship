// @vitest-environment happy-dom

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ApiRoutes,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { drawPage } from "../auth-pages.test-helper.ts";
import { mountInvitationAcceptance } from "./invitation.ts";

const INSPECT = "POST /api/v1/workspace-invitations/inspect";
const ACCEPT = "POST /api/v1/workspace-invitations/accept";
const SESSION = "GET /api/v1/session";

const pending = () =>
  jsonResponse({
    email: "jane@example.test",
    role: "member",
    status: "pending",
    workspaceName: "Home",
  });
const signedOut = () => problemResponse(401, { code: "session_invalid" });
const signedIn = () =>
  jsonResponse({
    status: "authenticated",
    workspace: { id: "own", name: "Own" },
  });
const accepted = () =>
  jsonResponse({
    next: "/app",
    status: "accepted",
    workspace: { id: "home", name: "Home" },
  });

/** Opens the invitation at `path` with `routes` answering. */
async function open(routes: ApiRoutes = {}, path = "/invite/private-token") {
  const api = stubApi(routes);
  history.replaceState({}, "", path);
  drawPage("internal/invite-shell");
  const navigate = vi.fn();
  await mountInvitationAcceptance(navigate);
  expect(document.body.innerHTML).not.toContain("private-token");
  return { api, navigate };
}

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const detail = () => screen.getByRole("status").textContent;
const link = (name: string) => screen.getByRole("link", { name });
const accept = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Accept invitation" });
const acceptOffered = () =>
  screen.queryByRole("button", { name: "Accept invitation" }) !== null;

beforeEach(() => sessionStorage.clear());

describe("AUTH-002 an invitation", () => {
  it.each([
    ["Sign in", "/auth/sign-in"],
    ["Create an account", "/auth/sign-up"],
  ])(
    "hands its token to “%s” once, never through the address or storage",
    async (name, page) => {
      const { navigate } = await open({
        [INSPECT]: pending(),
        [SESSION]: signedOut(),
      });
      expect(heading()).toBe("Join Home");
      expect(location.pathname).toBe("/invite/continue");
      expect(acceptOffered()).toBe(false);
      expect(fireEvent.click(link(name))).toBe(false);
      expect(navigate).toHaveBeenCalledWith(`${page}#invite=private-token`);
      expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not
        .toContain("private-token");
    },
  );

  it("[REL-045] offers nothing to press before that handover is ready", async () => {
    const session = deferred<Response>();
    const opened = open({ [INSPECT]: pending(), [SESSION]: session.promise });
    await waitFor(() => expect(heading()).toBe("Join Home"));
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    session.resolve(signedOut());
    await opened;
    expect(link("Sign in")).toBeTruthy();
  });

  it("is accepted by who is signed in, and opens that workspace", async () => {
    const { api } = await open({
      [ACCEPT]: accepted(),
      [INSPECT]: pending(),
      [SESSION]: signedIn(),
    });
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(accept());
    await waitFor(() => expect(heading()).toBe("Welcome to Home"));
    expect(api.bodies()).toMatchObject([{ token: "private-token" }, {
      token: "private-token",
    }]);
    expect(link("Open Kinship").getAttribute("href")).toBe("/app");
    expect(acceptOffered()).toBe(false);
    expect(sessionStorage.getItem("kinship.active-workspace")).toBe("home");
  });

  it("goes on after signing in with what the server kept, not with a token", async () => {
    const { api } = await open({
      [ACCEPT]: accepted(),
      [INSPECT]: pending(),
      [SESSION]: signedOut(),
    }, "/invite/continue");
    fireEvent.click(accept());
    await waitFor(() => expect(heading()).toBe("Welcome to Home"));
    for (const body of api.bodies()) expect(body).not.toHaveProperty("token");
  });

  it("can be tried again after a server failure, not after a refusal", async () => {
    await open({
      [ACCEPT]: [
        problemResponse(503),
        problemResponse(409, { code: "already_member" }),
      ],
      [INSPECT]: pending(),
      [SESSION]: signedIn(),
    });
    fireEvent.click(accept());
    await waitFor(() => expect(accept().disabled).toBe(false));
    expect(heading()).toBe("Join Home");
    fireEvent.click(accept());
    await waitFor(() => expect(acceptOffered()).toBe(false));
    expect(heading()).not.toBe("Join Home");
  });

  it("is not sent twice when an acceptance went unanswered", async () => {
    await open({
      [ACCEPT]: unreachable,
      [INSPECT]: pending(),
      [SESSION]: signedIn(),
    });
    fireEvent.click(accept());
    await waitFor(() => expect(acceptOffered()).toBe(false));
  });

  it("says why it cannot be used, and offers nothing to press", async () => {
    const said = new Set<string | null>();
    for (
      const [path, answer] of [
        ["/invite", undefined],
        [
          "/invite/private-token",
          problemResponse(410, { code: "invitation_expired" }),
        ],
        [
          "/invite/private-token",
          problemResponse(410, { code: "invitation_used" }),
        ],
        ["/invite/private-token", unreachable],
      ] as const
    ) {
      await open(answer ? { [INSPECT]: answer } : {}, path);
      said.add(detail());
      expect(screen.queryByRole("link")).toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
    }
    expect(said.size).toBe(4);
  });
});
