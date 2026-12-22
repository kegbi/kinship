// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { Integrations } from "./integrations.tsx";
// Fetched on the first press; at hand here, however busy the machine is.
import "../row-ending.tsx";
import "./connection-dialog.tsx";

const SESSION = "GET /api/v1/session";
const LIST = "GET /api/v1/settings/integrations/dav";
const ADD = "POST /api/v1/settings/integrations/dav";
const SYNC = "POST /api/v1/settings/integrations/dav/:id/sync";
const END = "DELETE /api/v1/settings/integrations/dav/:id";
const session = jsonResponse(workspaceSession());

const connection = {
  id: "00000000-0000-4000-8000-000000000010",
  isActive: true,
  lastOutcome: "never",
  name: "Work address book",
  remoteUrl: "https://dav.example.test/contacts/",
};
const listed = (...subscriptions: object[]) =>
  jsonResponse({ status: "ready", subscriptions });
const row = () => screen.findByRole("listitem");
const press = async (name: string) =>
  await userEvent.setup().click(await screen.findByRole("button", { name }));

describe("integrations", () => {
  it("adds a connection once all is filled in, and never shows its password again", async () => {
    const api = stubApi({
      [ADD]: [
        problemResponse(400),
        jsonResponse({ status: "configured", subscription: connection }, 201),
      ],
      [LIST]: listed(),
      [SESSION]: session,
    });
    await renderIsland(<Integrations />);
    await press("Add a connection");
    const user = userEvent.setup();
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Name"), `${connection.name}{Enter}`);
    expect(document.activeElement).toBe(dialog.getByLabelText("Address"));
    expect(api.calls()).not.toContain(ADD);
    await user.keyboard(connection.remoteUrl);
    await user.type(dialog.getByLabelText("User name"), "ada");
    await user.type(dialog.getByLabelText("Password"), "remote-secret{Enter}");
    await waitFor(() => expect(api.calls()).toContain(ADD));
    await dialog.findByRole("alert");
    expect(dialog.getByLabelText("Address")).toHaveProperty(
      "value",
      connection.remoteUrl,
    );
    await user.click(dialog.getByRole("button", { name: "Add connection" }));
    expect((await row()).textContent).toContain("Not synced yet");
    expect(api.bodies().at(-1)).toEqual({
      name: connection.name,
      password: "remote-secret",
      remoteUrl: connection.remoteUrl,
      username: "ada",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.body.innerHTML).not.toContain("remote-secret");
  });

  it("syncs, says what went wrong, and syncs again", async () => {
    const outcome = (subscription: object) =>
      jsonResponse({ status: "partial", subscription });
    stubApi({
      [LIST]: listed(connection),
      [SESSION]: session,
      [SYNC]: [
        problemResponse(409, { code: "integration_busy" }),
        outcome({ ...connection, lastOutcome: "partial" }),
        outcome({
          ...connection,
          lastOutcome: "success",
          lastSyncedAt: new Date().toISOString(),
        }),
      ],
    });
    await renderIsland(<Integrations />);
    await expectNoAxeViolations();
    const status = async () => within(await row()).getByRole("status");
    await press("Sync now");
    await waitFor(async () =>
      expect((await status()).textContent).toContain("already syncing")
    );
    await press("Sync now");
    await waitFor(async () =>
      expect((await status()).textContent).toContain("Not everything")
    );
    await press("Sync now");
    await waitFor(async () =>
      expect((await status()).textContent).toBe("Synced today")
    );
  });

  it("keeps a connection that was added while another one synced", async () => {
    const synced = deferred<Response>();
    const home = { ...connection, id: "home", name: "Home" };
    stubApi({
      [ADD]: jsonResponse({ status: "configured", subscription: home }, 201),
      [LIST]: listed(connection),
      [SESSION]: session,
      [SYNC]: synced.promise,
    });
    await renderIsland(<Integrations />);
    await press("Sync now");
    await press("Add a connection");
    const user = userEvent.setup();
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Name"), home.name);
    await user.type(dialog.getByLabelText("Address"), home.remoteUrl);
    await user.type(dialog.getByLabelText("User name"), "ada");
    await user.type(dialog.getByLabelText("Password"), "remote-secret{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    synced.resolve(
      jsonResponse({
        status: "success",
        subscription: { ...connection, lastOutcome: "partial" },
      }),
    );
    await screen.findByText(/Not everything/);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("turns a connection off only once that is confirmed", async () => {
    stubApi({
      [END]: [
        unreachable,
        jsonResponse({
          status: "disabled",
          subscription: { ...connection, isActive: false },
        }),
      ],
      [LIST]: listed(connection),
      [SESSION]: session,
    });
    await renderIsland(<Integrations />);
    await press("More for Work address book");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("menuitem", { name: "Turn off" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Turn off" }));
    await dialog.findByRole("alert");
    await user.click(dialog.getByRole("button", { name: "Turn off" }));
    await waitFor(async () =>
      expect((await row()).textContent).toContain("Turned off")
    );
    expect(screen.queryByRole("button", { name: "Sync now" })).toBeNull();
  });

  it("reads the connections again when they did not load", async () => {
    stubApi({ [LIST]: [unreachable, listed(connection)], [SESSION]: session });
    await renderIsland(<Integrations />);
    await press("Try again");
    await row();
  });
});
