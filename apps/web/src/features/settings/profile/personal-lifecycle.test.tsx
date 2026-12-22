// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { ids, workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import {
  readActiveWorkspace,
  setActiveWorkspace,
} from "../../../lib/workspace-context.ts";
import { PersonalLifecycle } from "./personal-lifecycle.tsx";
// Fetched on the first press; at hand here, however busy the machine is.
import "./lifecycle-question.tsx";

const IMPACT = "GET /api/v1/settings/personal-lifecycle";
const LEAVE = "POST /api/v1/settings/personal-lifecycle/leave";
const DELETE = "DELETE /api/v1/settings/personal-lifecycle";
const LEAVING = "LEAVE Personal";
const DELETING = "DELETE john@example.test";
const other = "00000000-0000-4000-8000-000000000009";
const workspace = { id: ids.workspace, name: "Personal" };

const impact = (finalOwner = false, elsewhere: readonly object[] = []) =>
  jsonResponse({
    activeSessionCount: 1,
    blockingWorkspaces: [...(finalOwner ? [workspace] : []), ...elsewhere],
    confirmations: { deleteIdentity: DELETING, leaveWorkspace: LEAVING },
    memberships: [{
      finalOwner,
      id: ids.member,
      role: "owner",
      status: "active",
      workspace,
    }],
    retainedLegalRecords: true,
    status: "ready",
  });

/** Signed in a moment ago, so no password is needed. */
const fresh = {
  session: {
    expiresAt: "2099-01-01T00:00:00.000Z",
    recentlyAuthenticatedUntil: "2099-01-01T00:00:00.000Z",
    remembered: false,
  },
};

const user = userEvent.setup();
const navigate = vi.fn();
const press = (name: string) =>
  user.click(screen.getByRole("button", { name }));

/** Presses one of the two and answers the question it opens. */
async function ask(name: string, routes: ApiRoutes, session: object = {}) {
  const api = stubApi({
    [IMPACT]: impact(),
    "GET /api/v1/session": jsonResponse(workspaceSession(session)),
    ...routes,
  });
  setActiveWorkspace(ids.workspace);
  await renderIsland(<PersonalLifecycle navigate={navigate} />);
  await press(name);
  const dialog = within(await screen.findByRole("alertdialog"));
  return {
    api,
    confirm: () => user.click(dialog.getByRole("button", { name })),
    dialog,
    password: () => dialog.queryByLabelText("Current password"),
    words: () => dialog.getByLabelText<HTMLInputElement>(/^Type/),
  };
}

afterEach(() => {
  navigate.mockClear();
  sessionStorage.clear();
});

describe("leaving a workspace and deleting an account", () => {
  it("leaves once the words are typed, and goes on where they still are", async () => {
    const { api, confirm, password, words } = await ask(
      "Leave this workspace",
      {
        [LEAVE]: jsonResponse({
          next: "/app",
          nextWorkspaceId: other,
          status: "left",
        }),
      },
      fresh,
    );
    await expectNoAxeViolations(screen.getByRole("alertdialog"));
    expect(password()).toBeNull();
    await user.type(words(), LEAVING);
    await confirm();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/app"));
    expect(api.bodies()).toEqual([{ confirmation: LEAVING }]);
    expect(readActiveWorkspace()).toBe(other);
  });

  it("asks for the password when the server wants it, and keeps the words", async () => {
    const wrong = problemResponse(403, { code: "reauthentication_required" });
    const { api, confirm, dialog, password, words } = await ask(
      "Delete your account",
      {
        [DELETE]: [
          wrong,
          wrong,
          jsonResponse({ next: "/auth/sign-in", status: "deleted" }),
        ],
      },
      fresh,
    );
    await user.type(words(), DELETING);
    await confirm();
    await waitFor(() => expect(password()).not.toBeNull());
    const asked = dialog.getByRole("alert").textContent;
    await user.type(password()!, "guess");
    await confirm();
    await waitFor(() =>
      expect(dialog.getByRole("alert").textContent).not.toBe(asked)
    );
    expect(words().value).toBe(DELETING);
    await user.type(password()!, " again");
    await confirm();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/auth/sign-in"));
    expect(api.bodies()).toEqual([
      { confirmation: DELETING },
      { confirmation: DELETING, password: "guess" },
      { confirmation: DELETING, password: "guess again" },
    ]);
    expect(readActiveWorkspace()).toBeUndefined();
  });

  it("asks for the password at once some hours after signing in", async () => {
    const { password } = await ask("Delete your account", {});
    expect(password()).not.toBeNull();
  });

  it("tells the only owner what comes first instead of asking", async () => {
    stubApi({
      [IMPACT]: impact(true),
      "GET /api/v1/session": jsonResponse(workspaceSession()),
    });
    await renderIsland(<PersonalLifecycle navigate={navigate} />);
    await press("Leave this workspace");
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("link", { name: "Members" }).getAttribute("href"))
      .toBe("/app/settings/members");
    expect(dialog.queryByRole("textbox")).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(document.activeElement)
        .toBe(screen.getByRole("button", { name: "Leave this workspace" }))
    );
  });

  it("leads into no settings when another workspace is what holds it up", async () => {
    stubApi({
      [IMPACT]: impact(false, [{ id: other, name: "Family" }]),
      "GET /api/v1/session": jsonResponse(workspaceSession()),
    });
    await renderIsland(<PersonalLifecycle navigate={navigate} />);
    await press("Delete your account");
    const dialog = within(await screen.findByRole("dialog"));
    dialog.getByText(/Family/);
    expect(dialog.queryByRole("link")).toBeNull();
  });

  it("asks nothing while it is not known what would happen", async () => {
    stubApi({
      [IMPACT]: [unreachable, impact()],
      "GET /api/v1/session": jsonResponse(workspaceSession()),
    });
    await renderIsland(<PersonalLifecycle navigate={navigate} />);
    await press("Leave this workspace");
    await screen.findByRole("alert");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await press("Leave this workspace");
    await screen.findByRole("alertdialog");
  });
});
