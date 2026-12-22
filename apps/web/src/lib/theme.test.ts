// @vitest-environment happy-dom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Theme, ThemeSaveEvent } from "./theme.ts";

const mocks = vi.hoisted(() => ({
  onSessionRevalidated: vi.fn(),
  resolveWorkspaceSession: vi.fn(),
  saveMemberUiState: vi.fn(),
  updateCachedSessionUiState: vi.fn(),
}));
vi.mock("./workspace-context.ts", () => ({
  onSessionRevalidated: mocks.onSessionRevalidated,
  resolveWorkspaceSession: mocks.resolveWorkspaceSession,
  updateCachedSessionUiState: mocks.updateCachedSessionUiState,
}));
vi.mock("../../../../packages/contracts/generated/auth-client.ts", () => ({
  saveMemberUiState: mocks.saveMemberUiState,
}));

const ready = (theme?: Theme) => ({
  session: { uiState: theme && { theme }, workspace: { id: "circle" } },
  status: "ready",
});
const saved = (theme: Theme) => ({ ok: true, value: { uiState: { theme } } });

const forced = () => document.documentElement.dataset.theme;
/** What the next page paints first, before it knows who is reading. */
const remembered = () => localStorage.getItem("kinship.theme");
const barColours = () =>
  [...document.querySelectorAll("meta")].map((meta) => meta.content);

/** The page's own module: each page load is a new one. */
async function page() {
  vi.resetModules();
  return await import("./theme.ts");
}

beforeEach(() => {
  vi.resetAllMocks();
  document.head.innerHTML =
    '<meta name="theme-color" content="white"><meta name="theme-color" content="black">';
  vi.stubGlobal("getComputedStyle", () => ({
    backgroundColor: `${forced()} page`,
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

it("forces a theme, colours the browser’s bar like the page, and gives both back", async () => {
  const { applyTheme } = await page();
  applyTheme("dark");
  expect([forced(), remembered()]).toEqual(["dark", "dark"]);
  expect(barColours()).toEqual(["dark page", "dark page"]);
  applyTheme("system");
  expect([forced(), remembered()]).toEqual([undefined, null]);
  expect(barColours()).toEqual(["white", "black"]);
});

it("changes the theme also where nothing can be remembered", async () => {
  const refuse = () => {
    throw new Error("storage disabled");
  };
  vi.stubGlobal("localStorage", {
    clear: () => undefined,
    removeItem: refuse,
    setItem: refuse,
  });
  const { applyTheme } = await page();
  applyTheme("dark");
  expect(forced()).toBe("dark");
  applyTheme("system");
  expect(forced()).toBeUndefined();
});

it("follows the theme the member saved, also when it changes elsewhere", async () => {
  mocks.resolveWorkspaceSession.mockResolvedValue(ready());
  const { applyTheme, mountThemeSync } = await page();
  applyTheme("dark");
  await mountThemeSync();
  expect([forced(), remembered()]).toEqual([undefined, null]);
  mocks.onSessionRevalidated.mock.calls[0]![0](ready("light"));
  expect([forced(), remembered()]).toEqual(["light", "light"]);
});

it("keeps the first paint’s theme while nobody is known", async () => {
  mocks.resolveWorkspaceSession.mockResolvedValue({ status: "unavailable" });
  const { applyTheme, mountThemeSync, themeSaver } = await page();
  applyTheme("dark");
  await mountThemeSync();
  expect([forced(), remembered()]).toEqual(["dark", "dark"]);
  expect(await themeSaver()).toBeUndefined();
});

it("shows a choice at once and saves only the last of a quick few", async () => {
  mocks.resolveWorkspaceSession.mockResolvedValue(ready("system"));
  const answers: ((value: unknown) => void)[] = [];
  mocks.saveMemberUiState.mockImplementation(() =>
    new Promise((resolve) => answers.push(resolve))
  );
  const { themeSaver } = await page();
  const saver = (await themeSaver())!;
  const events: ThemeSaveEvent[] = [];
  saver.subscribe((event) => events.push(event));
  saver.choose("light");
  saver.choose("system");
  saver.choose("dark");
  expect(forced()).toBe("dark");
  answers[0]!(saved("light"));
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  expect(forced()).toBe("dark");
  answers[1]!(saved("dark"));
  await vi.waitFor(() =>
    expect(events.at(-1)).toEqual({ phase: "saved", theme: "dark" })
  );
  expect(mocks.saveMemberUiState.mock.calls).toEqual([
    [{ theme: "light" }, "circle"],
    [{ theme: "dark" }, "circle"],
  ]);
  expect(saver.current()).toBe("dark");
});

it("goes back to the saved theme when a choice was not saved", async () => {
  mocks.resolveWorkspaceSession.mockResolvedValue(ready("light"));
  mocks.saveMemberUiState.mockRejectedValue(new Error("offline"));
  const { themeSaver } = await page();
  const saver = (await themeSaver())!;
  const events: ThemeSaveEvent[] = [];
  saver.subscribe((event) => events.push(event));
  saver.choose("dark");
  await vi.waitFor(() =>
    expect(events.at(-1)).toMatchObject({ phase: "failed", theme: "light" })
  );
  expect([forced(), saver.current()]).toEqual(["light", "light"]);
});
