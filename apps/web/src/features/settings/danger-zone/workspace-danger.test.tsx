// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiRoutes,
  deferred,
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
import { WorkspaceDanger } from "./workspace-danger.tsx";
// Fetched on the first press; at hand here, however busy the machine is.
import "../shared/typed-confirm.tsx";

const IMPACT = "GET /api/v1/settings/workspace-lifecycle";
const RESET = "POST /api/v1/settings/workspace-lifecycle/reset";
const DELETE = "DELETE /api/v1/settings/workspace-lifecycle";
const gone = (status: "deleted" | "reset") =>
  jsonResponse({ cleanupStatus: "complete", next: "/auth/sign-in", status });

/** What is in the workspace, and the token for having been told so. */
const impact = (people: number, impactToken: string) =>
  jsonResponse({
    activeSessionCount: 1,
    confirmations: {
      deleteWorkspace: "DELETE Personal",
      resetWorkspace: "RESET Personal",
    },
    counts: { members: 1, people },
    impactToken,
    status: "ready",
    workspace: { id: ids.workspace, name: "Personal" },
  });

const user = userEvent.setup();
const navigate = vi.fn();

/** Presses one of the two; the member signed in a moment ago. */
async function ask(name: string, routes: ApiRoutes) {
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession({
      session: {
        expiresAt: "2099-01-01T00:00:00.000Z",
        recentlyAuthenticatedUntil: "2099-01-01T00:00:00.000Z",
        remembered: false,
      },
    })),
    [IMPACT]: impact(3, "first"),
    ...routes,
  });
  setActiveWorkspace(ids.workspace);
  await renderIsland(<WorkspaceDanger navigate={navigate} />);
  await user.click(await screen.findByRole("button", { name }));
  const dialog = within(await screen.findByRole("alertdialog"));
  return {
    confirm: () => user.click(dialog.getByRole("button", { name })),
    dialog,
    password: () => dialog.queryByLabelText("Current password"),
    sent: () => api.requests().filter(({ method }) => method !== "GET"),
    words: () => dialog.getByLabelText<HTMLInputElement>(/^Type/),
  };
}

afterEach(() => {
  navigate.mockClear();
  sessionStorage.clear();
});

describe("resetting or deleting a workspace", () => {
  it("resets it once, for what the owner was told is in it", async () => {
    const answer = deferred<Response>();
    const { confirm, password, sent, words } = await ask(
      "Reset this workspace",
      { [RESET]: answer.promise },
    );
    await expectNoAxeViolations(screen.getByRole("alertdialog"));
    expect(password()).toBeNull();
    await confirm();
    expect(sent()).toEqual([]);
    await user.type(words(), "RESET Personal{Enter}{Enter}");
    answer.resolve(gone("reset"));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/auth/sign-in"));
    expect(sent().map(({ body }) => body)).toEqual([
      { confirmation: "RESET Personal", impactToken: "first" },
    ]);
    expect(readActiveWorkspace()).toBeUndefined();
  });

  it("asks for the password when the server wants it, and keeps the words", async () => {
    const { confirm, password, sent, words } = await ask(
      "Delete this workspace",
      {
        [DELETE]: [
          problemResponse(403, { code: "reauthentication_required" }),
          gone("deleted"),
        ],
      },
    );
    await user.type(words(), "DELETE Personal");
    await confirm();
    await waitFor(() => expect(password()).not.toBeNull());
    expect(words().value).toBe("DELETE Personal");
    await user.type(password()!, "a password");
    await confirm();
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(sent().at(-1)!.body).toEqual({
      confirmation: "DELETE Personal",
      impactToken: "first",
      password: "a password",
    });
  });

  it("says anew what goes when that has changed, and asks again", async () => {
    const { confirm, dialog, sent, words } = await ask("Reset this workspace", {
      [IMPACT]: [impact(3, "first"), impact(4, "second")],
      [RESET]: [
        problemResponse(409, { code: "stale_impact_preview" }),
        unreachable,
        gone("reset"),
      ],
    });
    await user.type(words(), "RESET Personal");
    await confirm();
    await waitFor(() => dialog.getByText(/^4\speople/));
    await confirm();
    await waitFor(() => expect(sent()).toHaveLength(2));
    await dialog.findByRole("alert");
    expect(navigate).not.toHaveBeenCalled();
    await confirm();
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(
      sent().map(({ body }) => (body as { impactToken: string }).impactToken),
    )
      .toEqual(["first", "second", "second"]);
  });

  it("offers neither while it is not known what would go", async () => {
    stubApi({
      "GET /api/v1/session": jsonResponse(workspaceSession()),
      [IMPACT]: [unreachable, impact(0, "first")],
    });
    await renderIsland(<WorkspaceDanger navigate={navigate} />);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getAllByRole("button")).toEqual([again]);
    await user.click(again);
    await screen.findByRole("button", { name: "Delete this workspace" });
  });
});
