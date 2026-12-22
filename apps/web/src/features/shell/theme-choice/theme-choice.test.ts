// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { drawShell } from "../../../testing/render.tsx";
import { shellMarkup } from "../../../testing/shell.ts";

const SAVE = "PATCH /api/v1/member/ui-state";

async function mount(answer: Response) {
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(
      workspaceSession({ uiState: { theme: "light" } }),
    ),
    [SAVE]: answer,
  });
  drawShell(shellMarkup());
  vi.resetModules();
  const { mountThemeChoice } = await import("./theme-choice.ts");
  await mountThemeChoice();
  return api;
}
const chosen = () =>
  document.querySelector<HTMLInputElement>("[name=theme]:checked")?.value;
const forced = () => document.documentElement.dataset.theme;

afterEach(() => {
  delete document.documentElement.dataset.theme;
  localStorage.clear();
  sessionStorage.clear();
});

it("shows the member's theme, and changes and saves another", async () => {
  const api = await mount(jsonResponse({ uiState: { theme: "dark" } }));
  expect(chosen()).toBe("light");
  screen.getByLabelText("dark").click();
  expect(forced()).toBe("dark");
  await waitFor(() => expect(api.bodies()).toEqual([{ theme: "dark" }]));
  expect(chosen()).toBe("dark");
});

it("goes back to the saved theme when the new one was refused", async () => {
  await mount(problemResponse(503));
  screen.getByLabelText("dark").click();
  await waitFor(() => expect(chosen()).toBe("light"));
  expect(forced()).toBe("light");
  expect(document.querySelector("#app-toasts")!.textContent)
    .not.toBe("");
});
