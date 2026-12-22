// @vitest-environment happy-dom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { WorkspaceSettings as Workspace } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiAnswer,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { WorkspaceSettings } from "./workspace-settings.tsx";

const SAVED = "PUT /api/v1/settings/workspace";
const chosen: Workspace = {
  defaultCurrencyCode: "EUR",
  defaultLocale: "de",
  defaultReminderTime: "09:00",
  defaultTimezone: "Europe/Berlin",
  name: "Personal",
  slug: "personal",
};

const user = userEvent.setup();
const save = () => user.click(screen.getByRole("button", { name: "Save" }));

async function open(workspace: Workspace, saved?: ApiAnswer) {
  const ready = jsonResponse({
    status: "ready",
    supportedCurrencyCodes: ["EUR", "USD"],
    workspace,
  });
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    "GET /api/v1/settings/workspace": ready,
    [SAVED]: saved ?? ready,
  });
  await renderIsland(<WorkspaceSettings />);
  await screen.findByLabelText("Name");
  return api;
}

describe("a workspace's general settings", () => {
  it("saves what is chosen and leaves the rest as it was", async () => {
    const api = await open(chosen);
    await user.type(screen.getByLabelText("Name"), " life");
    await user.selectOptions(screen.getByLabelText("Currency"), "USD");
    await save();
    await waitFor(() =>
      expect(api.bodies()).toEqual([{
        ...chosen,
        defaultCurrencyCode: "USD",
        name: "Personal life",
      }])
    );
    await expectNoAxeViolations();
  });

  it("sends no short name, time zone, or currency nobody chose", async () => {
    const { defaultCurrencyCode, defaultTimezone, slug, ...rest } = chosen;
    expect([defaultCurrencyCode, defaultTimezone, slug]).not
      .toContain(undefined);
    const api = await open(rest);
    await user.type(screen.getByLabelText("Name"), "!");
    await save();
    await waitFor(() =>
      expect(api.bodies()).toEqual([{ ...rest, name: "Personal!" }])
    );
  });

  it("goes to the short name when another workspace has it", async () => {
    await open(
      chosen,
      problemResponse(409, { code: "workspace_slug_conflict" }),
    );
    await save();
    const shortName = screen.getByLabelText("Short name");
    await waitFor(() => expect(document.activeElement).toBe(shortName));
    expect(shortName.getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
