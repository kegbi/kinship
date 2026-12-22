// @vitest-environment happy-dom
import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { CalendarFeedSettings } from "../calendar-feed/calendar-feed.tsx";
import { Members } from "../members/members.tsx";
import { PreferenceSettings } from "../preferences/preference-settings.tsx";
import { PersonalLifecycle } from "../profile/personal-lifecycle.tsx";
import { ProfileSettingsForm } from "../profile/profile-settings.tsx";
import { WorkspaceSettings } from "../workspace/workspace-settings.tsx";
import { jsonResponse, stubApi } from "../../../testing/api.ts";
import {
  ids,
  preferences,
  workspaceSession,
} from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { DANGER_ZONE, groups } from "../../../lib/settings-destinations.ts";
import { SETTINGS_SEARCH_INDEX } from "../../../lib/settings-search-index.ts";

const navigate = () => undefined;
/** What each page with single settings on it draws, and how one tells. */
const drawn: Readonly<Record<string, readonly [ui: ReactNode, ready: string]>> =
  {
    "/app/settings/members": [
      <Members key="members" navigate={navigate} />,
      "Members",
    ],
    "/app/settings/preferences": [
      <div key="preferences">
        <PreferenceSettings />
        <CalendarFeedSettings />
      </div>,
      "Language",
    ],
    "/app/settings/profile": [
      <div key="profile">
        <ProfileSettingsForm />
        <PersonalLifecycle navigate={navigate} />
      </div>,
      "First name",
    ],
    "/app/settings/workspace": [
      <WorkspaceSettings key="workspace" />,
      "Name",
    ],
  };
const controls = SETTINGS_SEARCH_INDEX.filter(({ href }) => href.includes("#"));
const pages = [...new Set(controls.map(({ href }) => href.split("#")[0]!))];

describe("what a search for a setting can find", () => {
  it("is every page, for whoever may open it", () => {
    const found = SETTINGS_SEARCH_INDEX.filter(({ page }) => !page)
      .map(({ access, href }) => ({ access, href }));
    const destinations = [
      ...groups.flatMap((group) => group.destinations),
      DANGER_ZONE,
    ].map(({ access, href }) => ({ access, href }));
    expect(found).toHaveLength(destinations.length);
    expect(found).toEqual(expect.arrayContaining(destinations));
  });

  it.each(pages)("is a control that %s has", async (page) => {
    stubApi({
      "GET /api/v1/session": jsonResponse(workspaceSession()),
      "GET /api/v1/settings/calendar-feed": jsonResponse({ status: "ready" }),
      "GET /api/v1/settings/members": jsonResponse({
        members: [{
          email: "john@example.test",
          id: ids.member,
          name: "John Doe",
          role: "owner",
          status: "active",
        }],
        status: "ready",
      }),
      "GET /api/v1/settings/preferences": jsonResponse({
        preferences: preferences(),
        status: "ready",
        supportedCurrencyCodes: [],
      }),
      "GET /api/v1/settings/profile": jsonResponse({
        profile: { email: "john@example.test", firstName: "John" },
        status: "ready",
      }),
      "GET /api/v1/settings/workspace": jsonResponse({
        status: "ready",
        supportedCurrencyCodes: [],
        workspace: {
          defaultLocale: "en",
          defaultReminderTime: "12:00",
          name: "Personal",
        },
      }),
      "GET /api/v1/workspace-members": jsonResponse({
        invitations: [],
        members: [],
        status: "ready",
      }),
    });
    const [ui, ready] = drawn[page]!;
    await renderIsland(ui);
    await screen.findByLabelText(ready);
    const missing = controls.filter(({ href }) => {
      const [on, control] = href.split("#");
      return on === page && !document.getElementById(control!);
    });
    expect(missing).toEqual([]);
  });
});
