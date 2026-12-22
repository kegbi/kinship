// @vitest-environment happy-dom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ApiAnswer,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { requestWorkspaceChange } from "../../../lib/workspace-context.ts";
import { ProfileSettingsForm } from "../profile/profile-settings.tsx";

const profile = {
  email: "john@example.test",
  firstName: "John",
  lastName: "Doe",
};
const ready = (fields: object = {}) =>
  jsonResponse({ profile: { ...profile, ...fields }, status: "ready" });
const user = userEvent.setup();
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const status = () => screen.getByRole("status").textContent;
const save = () => user.click(screen.getByRole("button", { name: "Save" }));

/** The profile stands for every form of settings. */
async function open(saved: ApiAnswer = ready()) {
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    "GET /api/v1/settings/profile": ready(),
    "PUT /api/v1/settings/profile": saved,
  });
  await renderIsland(<ProfileSettingsForm />);
  await screen.findByLabelText("First name");
  return api;
}
/** Whether the page may close without a question. */
const closes = () =>
  globalThis.dispatchEvent(new Event("beforeunload", { cancelable: true }));
const switching = () => requestWorkspaceChange("this one", "another one");

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.history.replaceState(null, "", "/");
});

describe("a form of settings", () => {
  it("says that something is not saved, and then that it is", async () => {
    await open();
    expect(status()).toBe("");
    await user.type(field("Last name"), "!");
    expect(status()).toBe("Unsaved changes");
    await user.keyboard("{Backspace}");
    expect(status()).toBe("");
    await user.type(field("Last name"), "!");
    await save();
    await waitFor(() => expect(status()).toBe("Saved"));
  });

  it("goes to the field the server refused, until it is changed", async () => {
    await open(problemResponse(400, {
      errors: { lastName: "Use another name.", unknown: "Not on this page." },
    }));
    await user.type(field("Last name"), "!");
    await save();
    await waitFor(() =>
      expect(document.activeElement).toBe(field("Last name"))
    );
    expect(field("Last name").getAttribute("aria-invalid")).toBe("true");
    screen.getByText("Use another name.");
    await user.keyboard("?");
    expect(field("Last name").hasAttribute("aria-invalid")).toBe(false);
    expect(screen.queryByText("Use another name.")).toBeNull();
  });

  it("keeps what was typed when nothing was saved", async () => {
    await open(unreachable);
    await user.type(field("Last name"), "!");
    await save();
    await screen.findByRole("alert");
    expect(field("Last name").value).toBe("Doe!");
    expect(status()).toBe("Unsaved changes");
  });

  it("asks before leaving or switching drops what is not saved", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    await open();
    expect(closes()).toBe(true);
    expect(switching().allowed).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    await user.type(field("Last name"), "!");
    expect(closes()).toBe(false);
    expect(switching().allowed).toBe(false);
    confirm.mockReturnValue(true);
    act(() => switching().proceed());
    expect(closes()).toBe(true);
  });

  it("opens at the control the address names", async () => {
    globalThis.history.replaceState(null, "", "#last-name");
    await open();
    expect(document.activeElement).toBe(field("Last name"));
  });

  it("reads the settings again when they did not load", async () => {
    stubApi({
      "GET /api/v1/session": jsonResponse(workspaceSession()),
      "GET /api/v1/settings/profile": [unreachable, ready()],
    });
    await renderIsland(<ProfileSettingsForm />);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByLabelText("First name");
  });
});
