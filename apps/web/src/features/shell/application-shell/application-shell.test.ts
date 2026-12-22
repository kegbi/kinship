// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { MEMBER_LAYOUT_SAVED_EVENT } from "../../../lib/app-shell.ts";
import { WORKSPACE_CHANGE_REQUEST_EVENT } from "../../../lib/workspace-context.ts";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { preferences, workspaceSession } from "../../../testing/fixtures.ts";
import { drawShell } from "../../../testing/render.tsx";
import { shellMarkup } from "../../../testing/shell.ts";

const SESSION = "GET /api/v1/session";
const SIGN_OUT = "POST /api/v1/sign-out";
const ENTRY = "POST /api/v1/application-entry";

const home = { id: "00000000-0000-4000-8000-000000000001", name: "Home" };
const club = { id: "00000000-0000-4000-8000-000000000002", name: "Club" };
const both = [home, club];
const member = { id: "member", role: "member" as const };
const session = (overrides = {}) =>
  workspaceSession({ workspace: home, workspaces: [home], ...overrides });
const serve = (overrides = {}) =>
  stubApi({ [SESSION]: jsonResponse(session(overrides)) });

/** Draws the page and opens the shell, as its own document would. */
async function open(
  options: { readonly page?: string; readonly pageId?: string } = {},
) {
  drawShell(shellMarkup(options.page));
  document.body.dataset.pageId = options.pageId ?? "app.today";
  vi.resetModules();
  const { mountApplicationShell } = await import("./application-shell.ts");
  const navigate = vi.fn();
  const answer = await mountApplicationShell(navigate);
  return { answer, navigate };
}
const access = () => within(document.querySelector("#access-state")!);
const shell = () => document.querySelector<HTMLElement>("#protected-shell")!;
const messages = () => screen.getByRole("list", { name: "Messages" });
function cache(value: unknown): void {
  sessionStorage.setItem(
    "kinship.session",
    JSON.stringify({ savedAt: Date.now(), session: value }),
  );
}

beforeEach(() => history.replaceState({}, "", "/app"));
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  delete document.body.dataset.pageId;
});

describe("the session gate", () => {
  it("shows the page and whose it is once the session answers", async () => {
    serve({ principal: { displayName: "Alex Sample", userId: "user" } });
    const { answer } = await open();
    expect(answer?.workspace).toEqual(home);
    expect(shell().hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("#access-state")!.hidden)
      .toBe(true);
    expect(document.querySelector("[data-member-portrait]")?.textContent)
      .toBe("AS");
  });

  it("asks a signed-out visitor to sign in and shows nothing else", async () => {
    stubApi({
      [ENTRY]: problemResponse(409, { code: "entry_invalid" }),
      [SESSION]: problemResponse(401, { code: "session_invalid" }),
    });
    const { answer } = await open();
    expect(answer).toBeUndefined();
    expect(shell().hidden).toBe(true);
    expect(access().getByRole("link", { name: "Sign in" }))
      .toHaveProperty("href", expect.stringContaining("/auth/sign-in"));
    expect(document.activeElement?.id).toBe("access-state");
  });

  it("offers another try when the server cannot be reached", async () => {
    stubApi({ [SESSION]: unreachable });
    const { answer } = await open();
    expect(answer).toBeUndefined();
    const reload = vi.spyOn(globalThis.location, "reload")
      .mockImplementation(() => undefined);
    access().getByRole("button", { name: "Try again" }).click();
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([
    ["settings.members", "member", "/app/settings"],
    ["settings.import-new", "member", "/app/settings"],
    ["people.audit", "member", "/app/people"],
    ["settings.workspace-danger", "admin", "/app/settings"],
  ])("closes %s to a %s and leads back to %s", async (pageId, role, back) => {
    serve({ member: { id: "member", role } });
    const { answer } = await open({ pageId });
    expect(answer).toBeUndefined();
    expect(shell().hidden).toBe(true);
    expect(new URL(access().getByRole<HTMLAnchorElement>("link").href).pathname)
      .toBe(back);
    document.querySelector<HTMLElement>(".skip-link")!.click();
    expect(document.activeElement?.id).toBe("forbidden-main-content");
  });

  it("takes from the page what only admins or owners may use", async () => {
    serve({ member: { id: "member", role: "admin" } });
    await open({
      page:
        "<p data-requires-workspace-admin>Members</p><p data-requires-workspace-owner>Delete</p>",
    });
    expect(screen.queryByText("Members")).not.toBeNull();
    expect(screen.queryByText("Delete")).toBeNull();
  });

  it("GOVERNANCE-001 stops at a legal document the member has not accepted", async () => {
    history.replaceState({}, "", "/app/journal?view=recent");
    serve({
      requiredLegalDocuments: [{
        content: "Terms",
        documentType: "terms",
        id: "00000000-0000-4000-8000-000000000101",
        version: "2026-08",
      }],
    });
    const { answer, navigate } = await open({ pageId: "journal.index" });
    expect(answer).toBeUndefined();
    expect(navigate).toHaveBeenCalledWith(
      "/app/compliance?next=%2Fapp%2Fjournal%3Fview%3Drecent",
    );
  });

  it("closes a page drawn from a kept session once the role is gone", async () => {
    cache(session());
    serve({ member });
    await open({
      page: "<p data-requires-workspace-admin>Invitations</p>",
      pageId: "settings.members",
    });
    await waitFor(() => access().getByRole("heading"));
    expect(screen.queryByText("Invitations")).toBeNull();
    expect(shell().hidden).toBe(true);
  });

  it("closes a page drawn from a kept session once it has ended", async () => {
    cache(session());
    stubApi({
      [ENTRY]: problemResponse(409, { code: "entry_invalid" }),
      [SESSION]: problemResponse(401, { code: "session_invalid" }),
    });
    await open();
    await waitFor(() => access().getByRole("link", { name: "Sign in" }));
    expect(shell().hidden).toBe(true);
  });
});

describe("switching workspaces", () => {
  const choose = async (id: string) => {
    const select = screen.getByLabelText<HTMLSelectElement>("Switch workspace");
    select.value = id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => expect(select.disabled).toBe(false));
    return select;
  };

  it("offers a choice only when there is one", async () => {
    serve();
    await open();
    expect(
      document.querySelector<HTMLElement>("#workspace-switcher-container")!
        .hidden,
    ).toBe(true);
  });

  it("opens the same page in the other workspace", async () => {
    const api = serve({ workspaces: both });
    const { navigate } = await open();
    api.route(
      SESSION,
      jsonResponse(session({ workspace: club, workspaces: both })),
    );
    await choose(club.id);
    expect(navigate).toHaveBeenCalledWith("/app");
    expect(sessionStorage.getItem("kinship.active-workspace")).toBe(club.id);
  });

  it("stays when the other one refuses, and says so", async () => {
    const api = serve({ workspaces: both });
    const { navigate } = await open();
    api.route(SESSION, problemResponse(403));
    const select = await choose(club.id);
    expect(select.value).toBe(home.id);
    expect(navigate).not.toHaveBeenCalled();
    expect(messages().textContent).toContain("can’t be opened");
  });

  it("stays when the browser will not store the choice", async () => {
    const api = serve({ workspaces: both });
    const { navigate } = await open();
    api.route(
      SESSION,
      jsonResponse(session({ workspace: club, workspaces: both })),
    );
    vi.stubGlobal("sessionStorage", {
      getItem: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new DOMException("Unavailable", "SecurityError");
      },
    });
    const select = await choose(club.id);
    expect(select.value).toBe(home.id);
    expect(navigate).not.toHaveBeenCalled();
    expect(messages().textContent).toContain("would not store");
  });

  it("keeps a page whose changes are not saved", async () => {
    serve({ workspaces: both });
    const { navigate } = await open();
    const hold = (event: Event) => event.preventDefault();
    globalThis.addEventListener(WORKSPACE_CHANGE_REQUEST_EVENT, hold);
    onTestFinished(() =>
      globalThis.removeEventListener(WORKSPACE_CHANGE_REQUEST_EVENT, hold)
    );
    const select = await choose(club.id);
    expect(select.value).toBe(home.id);
    expect(navigate).not.toHaveBeenCalled();
    expect(messages().textContent).toContain("changes kept");
  });
});

describe("signing out", () => {
  const press = () => screen.getByText("Sign out").click();

  it("leaves for where the server says", async () => {
    stubApi({
      [SESSION]: jsonResponse(session()),
      [SIGN_OUT]: jsonResponse({ next: "/auth/sign-in", status: "signed-out" }),
    });
    const { navigate } = await open();
    press();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/auth/sign-in"));
  });

  it("stays and can be tried again when it did not work", async () => {
    stubApi({ [SESSION]: jsonResponse(session()), [SIGN_OUT]: unreachable });
    const { navigate } = await open();
    press();
    await waitFor(() =>
      expect(messages().textContent).toContain("still signed in")
    );
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByText<HTMLButtonElement>("Sign out").disabled)
      .toBe(false);
  });
});

it("APR-010 follows the member's page width, also when they just changed it", async () => {
  serve({ preferences: preferences({ fluidLayout: true }) });
  await open();
  expect(shell().dataset.fluidLayout).toBe("true");
  const save = (fluidLayout: boolean, workspaceId: string) =>
    shell().dispatchEvent(
      new CustomEvent(MEMBER_LAYOUT_SAVED_EVENT, {
        detail: { fluidLayout, workspaceId },
      }),
    );
  save(false, club.id);
  expect(shell().dataset.fluidLayout).toBe("true");
  save(false, home.id);
  expect(shell().dataset.fluidLayout).toBe("false");
});
