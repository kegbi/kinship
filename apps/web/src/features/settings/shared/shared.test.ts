// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { jsonResponse, stubApi, unreachable } from "../../../testing/api.ts";
import { ids, workspaceSession } from "../../../testing/fixtures.ts";
import {
  browserNavigate,
  managesWorkspace,
  resolveSettingsContext,
} from "./context.ts";
import { languageChoices, languageName } from "./language.ts";

const SESSION = "GET /api/v1/session";

describe("what a settings page starts from", () => {
  it("is the workspace and the role, and the rest only when asked for", async () => {
    stubApi({ [SESSION]: jsonResponse(workspaceSession()) });
    await expect(resolveSettingsContext()).resolves.toEqual({
      role: "owner",
      workspaceId: ids.workspace,
    });
    await expect(
      resolveSettingsContext({ stepUp: true, timePreferences: true }),
    ).resolves.toMatchObject({
      passwordRequired: true,
      timePreferences: { effectiveTimezone: "UTC" },
    });
    expect(managesWorkspace("admin")).toBe(true);
    expect(managesWorkspace("member")).toBe(false);
  });

  it("is nothing when the session cannot be confirmed", async () => {
    stubApi({ [SESSION]: unreachable });
    await expect(resolveSettingsContext()).resolves.toBeUndefined();
  });

  it("leads elsewhere through the browser", () => {
    const assign = vi.spyOn(globalThis.location, "assign")
      .mockImplementation(() => undefined);
    browserNavigate("/auth/sign-in");
    expect(assign).toHaveBeenCalledWith("/auth/sign-in");
    assign.mockRestore();
  });
});

it("names a language only when the tag means one", () => {
  expect(languageName("en-GB")).toBe("English (United Kingdom)");
  expect(languageName("xx-xx")).toBeUndefined();
  expect(languageName("not a tag")).toBeUndefined();
});

it("offers the saved language, also one that is not on the list", () => {
  const offered = (saved: string) =>
    languageChoices(saved).filter(({ tag }) => tag === saved);
  expect(offered("de")).toEqual([{ name: "German", tag: "de" }]);
  expect(offered("en-ZA")).toEqual([
    { name: "English (South Africa)", tag: "en-ZA" },
  ]);
});
