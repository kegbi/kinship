// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { ApiAccess } from "./api-access.tsx";
// Fetched on the first press; at hand here, however busy the machine is.
import "../row-ending.tsx";
import "./token-dialog.tsx";

const SESSION = "GET /api/v1/session";
const LIST = "GET /api/v1/settings/api-tokens";
const CREATE = "POST /api/v1/settings/api-tokens";
const REVOKE = "DELETE /api/v1/settings/api-tokens/:id";
const secret = `kin_pat_${"a".repeat(36)}.${"b".repeat(43)}`;

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

function token(name: string, overrides: Record<string, unknown> = {}) {
  return {
    createdAt: inDays(-30),
    id: `00000000-0000-4000-8000-${String(name.length).padStart(12, "0")}`,
    issuer: { email: "jane@example.test", name: "Jane Doe" },
    name,
    scopes: ["people:read"],
    ...overrides,
  };
}

const offered = ["people:read", "tasks:read", "tasks:create", "people:delete"];
const listed = (...records: object[]) =>
  jsonResponse({ records, scopes: offered, status: "ready" });

/** Signed in `hours` ago, of the three that need no password. */
const session = (hours = 1) =>
  jsonResponse(workspaceSession({
    session: {
      expiresAt: inDays(1),
      recentlyAuthenticatedUntil: inDays((3 - hours) / 24),
      remembered: false,
    },
  }));
const created = (request: { readonly body: unknown }) => {
  const { password: _, ...rest } = request.body as Record<string, unknown>;
  return jsonResponse({
    record: { createdAt: inDays(0), id: token("").id, ...rest },
    secret,
    status: "created",
  }, 201);
};

async function open(): Promise<UserEvent> {
  await renderIsland(<ApiAccess />);
  await screen.findByRole("button", { name: "Create a token" });
  return userEvent.setup();
}

async function fill(user: UserEvent, name: string): Promise<HTMLElement> {
  await user.click(screen.getByRole("button", { name: "Create a token" }));
  const dialog = await screen.findByRole("dialog");
  if (name) await user.type(within(dialog).getByLabelText("Name"), name);
  return dialog;
}

const save = (user: UserEvent) =>
  user.click(screen.getByRole("button", { name: "Create token" }));

describe("API access", () => {
  it("lists what each token may do, and folds away the ones that ended", async () => {
    stubApi({
      [LIST]: listed(
        token("Desktop", { expiresAt: inDays(1), lastUsedAt: inDays(-1) }),
        token("Old phone", { revokedAt: inDays(-2) }),
        token("Trial", { expiresAt: inDays(-3) }),
      ),
      [SESSION]: session(),
    });
    await open();
    const working = screen.getByRole("list", { name: "Tokens" });
    expect(within(working).getAllByRole("listitem")).toHaveLength(1);
    expect(working.textContent).toContain("Read people");
    expect(working.textContent).toContain(
      "Used yesterday · until tomorrow · made by Jane Doe",
    );
    const ended = screen.getByText("Tokens that no longer work")
      .closest("details")!;
    expect(ended.open).toBe(false);
    expect(ended.textContent).toContain("Revoked 2 days ago");
    expect(ended.textContent).toContain("Ended 3 days ago");
    await expectNoAxeViolations();
  });

  it("makes a token that only reads, and shows it until it is put away", async () => {
    const api = stubApi({
      [CREATE]: created,
      [LIST]: listed(),
      [SESSION]: session(),
    });
    const user = await open();
    await fill(user, "Desktop");
    await expectNoAxeViolations();
    await save(user);
    const field = await screen.findByLabelText<HTMLInputElement>("Token");
    expect(field.value).toBe(secret);
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(api.bodies()).toEqual([
      { name: "Desktop", scopes: ["people:read", "tasks:read"] },
    ]);
    expect(screen.getByLabelText("Claude Code command").textContent)
      .toContain(`Bearer ${secret}`);
    expect(screen.getByRole("list", { name: "Tokens" }).textContent)
      .toContain("Desktop");

    await user.click(screen.getByRole("button", { name: "I’ve saved it" }));
    expect(document.body.innerHTML).not.toContain(secret);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Create a token" }),
    );
  });

  it("allows exactly what is ticked, through the last day it works", async () => {
    const api = stubApi({
      [CREATE]: created,
      [LIST]: listed(),
      [SESSION]: session(),
    });
    const user = await open();
    const dialog = await fill(user, "Clean-up");
    await user.click(
      within(dialog).getByRole("radio", { name: "Only what I choose" }),
    );
    const tick = (name: string) =>
      user.click(within(dialog).getByRole("checkbox", { name }));
    await tick("Read tasks");
    await tick("Delete people");
    await user.type(within(dialog).getByLabelText(/^Until/), "2099-01-31");
    await save(user);
    await screen.findByLabelText("Token");
    expect(api.bodies()).toEqual([{
      expiresAt: "2099-01-31T23:59:00.000Z",
      name: "Clean-up",
      scopes: ["people:read", "people:delete"],
    }]);
  });

  it("sends nothing without a name or anything allowed", async () => {
    const api = stubApi({ [LIST]: listed(), [SESSION]: session() });
    const user = await open();
    const dialog = await fill(user, "");
    await save(user);
    expect(document.activeElement).toBe(within(dialog).getByLabelText("Name"));
    await user.keyboard("Nothing");
    await user.click(
      within(dialog).getByRole("radio", { name: "Only what I choose" }),
    );
    for (const name of ["Read people", "Read tasks"]) {
      await user.click(within(dialog).getByRole("checkbox", { name }));
    }
    await save(user);
    expect(within(dialog).getByRole("alert").textContent)
      .toMatch(/at least one/);
    expect(api.calls()).not.toContain(CREATE);
  });

  it("asks for the password when the server does, and keeps what was typed", async () => {
    const api = stubApi({
      [CREATE]: [
        problemResponse(403, { code: "reauthentication_required" }),
        jsonResponse({ record: token("Desktop"), secret, status: "created" }),
      ],
      [LIST]: listed(),
      [SESSION]: session(),
    });
    const user = await open();
    await fill(user, "Desktop");
    expect(screen.queryByLabelText("Current password")).toBeNull();
    await save(user);
    const password = await screen.findByLabelText("Current password");
    expect(document.activeElement).toBe(password);
    await user.type(password, "correct horse{Enter}");
    await screen.findByLabelText("Token");
    expect(api.bodies()[1]).toEqual({
      name: "Desktop",
      password: "correct horse",
      scopes: ["people:read", "tasks:read"],
    });
  });

  it("looks for a token whose answer was lost, for it may work already", async () => {
    stubApi({
      [CREATE]: unreachable,
      [LIST]: [listed(), listed(token("Desktop"))],
      [SESSION]: session(),
    });
    const user = await open();
    const dialog = await fill(user, "Desktop");
    await save(user);
    await within(dialog).findByRole("alert");
    await screen.findByRole("button", {
      hidden: true,
      name: "More for Desktop",
    });
  });

  it("asks for it at once when the session is not fresh", async () => {
    stubApi({ [LIST]: listed(), [SESSION]: session(4) });
    const user = await open();
    await fill(user, "Desktop");
    expect(screen.getByLabelText("Current password")).toBeTruthy();
  });

  it("revokes a token once that is confirmed", async () => {
    const desktop = token("Desktop");
    const api = stubApi({
      [LIST]: listed(desktop),
      [REVOKE]: [
        problemResponse(503, { detail: "Try again in a minute." }),
        jsonResponse({
          record: { ...desktop, issuer: undefined, revokedAt: inDays(0) },
          status: "revoked",
        }),
      ],
      [SESSION]: session(),
    });
    const user = await open();
    await user.click(screen.getByRole("button", { name: "More for Desktop" }));
    await user.click(await screen.findByRole("menuitem", { name: "Revoke" }));
    const question = await screen.findByRole("alertdialog");
    const confirm = within(question).getByRole("button", { name: "Revoke" });
    await user.click(confirm);
    expect((await within(question).findByRole("alert")).textContent)
      .toBe("Try again in a minute.");
    await user.click(confirm);
    await waitFor(() =>
      expect(screen.queryByRole("list", { name: "Tokens" })).toBeNull()
    );
    expect(screen.getByText("Tokens that no longer work")).toBeTruthy();
    expect(api.requests().at(-1)?.params).toEqual({ id: desktop.id });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Create a token" }),
    );
  });

  it("copies the address, and says so when the browser refuses", async () => {
    stubApi({ [LIST]: listed(), [SESSION]: session() });
    const user = await open();
    const write = vi.spyOn(navigator.clipboard, "writeText");
    const copy = screen.getByRole("button", { name: "Copy the address" });
    await user.click(copy);
    await waitFor(() => expect(copy.textContent).toContain("Copied"));
    expect(write).toHaveBeenCalledWith(
      `${globalThis.location.origin}/api/v1/mcp`,
    );
    write.mockRejectedValue(new Error("denied"));
    await user.click(copy);
    await screen.findByText(/didn’t allow it/);
  });

  it("offers to try again when the tokens did not load", async () => {
    stubApi({
      [LIST]: [unreachable, listed(token("Desktop"))],
      [SESSION]: session(),
    });
    await renderIsland(<ApiAccess />);
    await userEvent.setup().click(
      await screen.findByRole("button", { name: "Try again" }),
    );
    expect(await screen.findByText("Desktop")).toBeTruthy();
  });
});
