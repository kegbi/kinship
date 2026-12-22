// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { SettingsOverview } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { jsonResponse, stubApi, unreachable } from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { drawShell, element } from "../../../testing/render.tsx";
import { memberOf } from "../../../lib/member.ts";
import { mountSettingsOverview, overviewValues } from "./overview.ts";

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString();

/** What a plain member is told. */
const plain: SettingsOverview = {
  lists: { contactMethodTypes: 10, relationshipTypes: 26, tags: 1 },
  preferences: {
    locale: "en-GB",
    measurementSystem: "metric",
    timezone: "America/New_York",
  },
  profile: { email: "john@example.test", name: "John Doe" },
  sessions: 2,
  status: "ready",
  workspace: {
    defaultReminderTime: "12:00",
    name: "Personal",
    timezone: "UTC",
  },
};

/** Each value with plain spaces, as it reads. */
function said(overview: SettingsOverview) {
  return Object.fromEntries(
    Object.entries(overviewValues(overview, memberOf(workspaceSession())))
      .map(([page, value]) => [page, value?.replaceAll(/\s/g, " ")]),
  );
}

describe("settings overview", () => {
  it("says what every setting is now", () => {
    expect(said({
      ...plain,
      apiTokens: 2,
      files: { bytes: 35_651_584, count: 12 },
      lastExportAt: daysAgo(22),
      lastImportAt: daysAgo(1),
      members: { active: 3, invited: 1 },
      workspace: { ...plain.workspace, defaultCurrency: "USD" },
    })).toEqual({
      "settings.api-access": "2 tokens",
      "settings.export": "Last export: 3 weeks ago",
      "settings.import": "Last import: yesterday",
      "settings.members": "3 people, 1 invited",
      "settings.personalization": "1 tag, 10 contact types, 26 relationships",
      "settings.preferences": "English (United Kingdom), New York time, metric",
      "settings.profile": "John Doe, john@example.test",
      "settings.security": "Two sessions",
      "settings.storage": "12 files, 34 MB",
      "settings.workspace": "US dollars, reminders at 12:00 PM",
    });
  });

  it("has a word for what was never used", () => {
    expect(said({
      ...plain,
      apiTokens: 0,
      files: { bytes: 0, count: 0 },
      members: { active: 1, invited: 0 },
      sessions: 1,
    })).toMatchObject({
      "settings.api-access": "No tokens",
      "settings.export": "Last export: never",
      "settings.import": undefined,
      "settings.members": "Only you",
      "settings.security": "One session",
      "settings.storage": "No files yet",
      "settings.workspace": "Reminders at 12:00 PM",
    });
  });

  it("says nothing about what a plain member may not open", () => {
    const values = said(plain);
    for (const page of ["api-access", "export", "members", "storage"]) {
      expect(values[`settings.${page}`]).toBeUndefined();
    }
  });

  it.each([
    ["fills the rows once they are known", jsonResponse(plain), "Two sessions"],
    ["leaves the rows as they are without an answer", unreachable, ""],
  ])("%s", async (_name, answer, value) => {
    stubApi({
      "GET /api/v1/session": jsonResponse(workspaceSession()),
      "GET /api/v1/settings/overview": answer,
    });
    drawShell(`
      <a id="security"><span data-settings-value="settings.security"></span></a>
      <a id="import"><span data-settings-value="settings.import">A file</span></a>
    `);
    await mountSettingsOverview();
    expect(element("#security").textContent).toBe(value);
    expect(element("#import").textContent).toBe("A file");
  });
});
