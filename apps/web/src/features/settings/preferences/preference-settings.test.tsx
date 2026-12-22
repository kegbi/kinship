// @vitest-environment happy-dom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MemberPreferences } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import { jsonResponse, stubApi } from "../../../testing/api.ts";
import {
  ids,
  preferences,
  workspaceSession,
} from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { MEMBER_LAYOUT_SAVED_EVENT } from "../../../lib/app-shell.ts";
import { PreferenceSettings } from "./preference-settings.tsx";

const chosen: MemberPreferences = {
  contactNameOrder: "family_given_nickname",
  contactSortOrder: "family_name_asc",
  currencyCode: "EUR",
  digestTime: "08:00",
  fluidLayout: true,
  locale: "de",
  measurementSystem: "imperial",
  reminderDelivery: "both",
  temperatureScale: "fahrenheit",
  timezone: "Europe/Berlin",
};

const user = userEvent.setup();
const save = () => user.click(screen.getByRole("button", { name: "Save" }));

async function open(saved: Partial<MemberPreferences> = {}) {
  const { digestTime, ...rest } = saved;
  const resolved = preferences({ ...rest, ...(digestTime && { digestTime }) });
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    "* /api/v1/settings/preferences": jsonResponse({
      preferences: resolved,
      status: "ready",
      supportedCurrencyCodes: ["EUR", "USD"],
    }),
    "PATCH /api/v1/member/ui-state": jsonResponse({
      status: "ready",
      uiState: { theme: "dark" },
    }),
  });
  await renderIsland(<PreferenceSettings />);
  await screen.findByLabelText("Language");
  return api;
}

describe("preferences", () => {
  it("shows every choice as it is saved, and saves it the same", async () => {
    const api = await open(chosen);
    await save();
    await waitFor(() => expect(api.bodies()).toEqual([chosen]));
    await expectNoAxeViolations();
  });

  it("stops the digest when its time is emptied", async () => {
    const api = await open(chosen);
    await user.clear(screen.getByLabelText("Daily digest"));
    await save();
    await waitFor(() =>
      expect(api.bodies()).toEqual([{ ...chosen, digestTime: null }])
    );
  });

  it("leaves the time zone and the currency to the workspace", async () => {
    const api = await open();
    await user.selectOptions(screen.getByLabelText("Show names as"), [
      "family_given_nickname",
    ]);
    await save();
    await waitFor(() => expect(api.bodies()).toHaveLength(1));
    const [sent] = api.bodies() as readonly MemberPreferences[];
    expect(sent!.contactNameOrder).toBe("family_given_nickname");
    expect(sent).not.toHaveProperty("timezone");
    expect(sent).not.toHaveProperty("currencyCode");
  });

  it("tells the page around it about a new width at once", async () => {
    const heard = vi.fn();
    const listener = (event: Event) => heard((event as CustomEvent).detail);
    document.addEventListener(MEMBER_LAYOUT_SAVED_EVENT, listener);
    await open({ fluidLayout: true });
    await save();
    await waitFor(() =>
      expect(heard).toHaveBeenCalledWith({
        fluidLayout: true,
        workspaceId: ids.workspace,
      })
    );
    document.removeEventListener(MEMBER_LAYOUT_SAVED_EVENT, listener);
  });

  it("saves a theme by itself, as soon as it is chosen", async () => {
    const api = await open();
    const dark = screen.getByRole<HTMLInputElement>("radio", { name: "Dark" });
    await waitFor(() => expect(dark.disabled).toBe(false));
    await user.click(dark);
    await waitFor(() => expect(api.bodies()).toEqual([{ theme: "dark" }]));
    expect(dark.checked).toBe(true);
  });

  it("shows how a date reads in the language chosen", async () => {
    await open();
    await user.selectOptions(screen.getByLabelText("Language"), "German");
    expect(document.getElementById("language-hint")!.textContent)
      .toContain("21. Dezember 2026");
  });
});
