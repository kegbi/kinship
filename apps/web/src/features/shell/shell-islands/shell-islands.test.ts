// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../../testing/api.ts";
import { ids, workspaceSession } from "../../../testing/fixtures.ts";
import { drawShell, element } from "../../../testing/render.tsx";
import { shellMarkup } from "../../../testing/shell.ts";
import {
  type ShellIslandLoaders,
  startApplicationShell,
} from "./shell-islands.ts";

const field = () => element<HTMLInputElement>("#global-people-search-input");
const searchButton = () => element("[data-global-people-search-open]");
const link = () => screen.getByRole("link", { name: "Elsewhere" });
const failures = () => screen.queryAllByRole("button", { name: "Dismiss" });
const send = (target: EventTarget, type: string) =>
  target.dispatchEvent(new Event(type, { bubbles: true }));
function press(target: EventTarget, key: string, ctrlKey = false) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ctrlKey,
    key,
  });
  target.dispatchEvent(event);
  return event;
}
/** Lets whatever the shell started, also what waits for idle, run to its end. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Starts the shell on a page, with islands that only say they were mounted. */
async function start(
  options: {
    readonly before?: () => void;
    readonly pageId?: string;
    readonly session?: Response;
  } = {},
) {
  stubApi({
    "GET /api/v1/notifications": jsonResponse({
      items: [],
      status: "ready",
      unreadCount: 0,
    }),
    "GET /api/v1/session": options.session ?? jsonResponse(workspaceSession()),
    "POST /api/v1/application-entry": problemResponse(409),
  });
  drawShell(shellMarkup('<main><a href="#there">Elsewhere</a></main>'));
  document.body.dataset.pageId = options.pageId ?? "app.today";
  element("#protected-shell").hidden = false;
  options.before?.();
  const mounted = {
    add: vi.fn((_opener?: HTMLButtonElement) => () => undefined),
    bell: vi.fn(() => () => undefined),
    search: vi.fn((..._how: unknown[]) => () => undefined),
  };
  const loads = {
    add: vi.fn<ShellIslandLoaders["add"]>()
      .mockResolvedValue({ mountAdd: mounted.add }),
    bell: vi.fn<ShellIslandLoaders["bell"]>()
      .mockResolvedValue({ mountNotificationBell: mounted.bell }),
    search: vi.fn<ShellIslandLoaders["search"]>()
      .mockResolvedValue({ mountGlobalPeopleSearch: mounted.search }),
  };
  onTestFinished(await startApplicationShell(loads));
  return { loads, mounted };
}

beforeEach(() => sessionStorage.clear());

it.each([
  ["is signed out", { session: problemResponse(401) }],
  ["may not open the page", {
    pageId: "settings.members",
    session: jsonResponse(
      workspaceSession({ member: { id: ids.member, role: "member" } }),
    ),
  }],
])("loads nothing for someone who %s", async (_, options) => {
  const { loads } = await start(options);
  send(field(), "focusin");
  press(document, "k", true);
  element('[data-add="task"]').click();
  await settled();
  for (const load of Object.values(loads)) expect(load).not.toHaveBeenCalled();
});

describe("the search in the header", () => {
  it("is fetched ahead, and mounted on the first move toward it", async () => {
    const { loads, mounted } = await start();
    await waitFor(() => expect(loads.search).toHaveBeenCalled());
    await settled();
    expect(mounted.search).not.toHaveBeenCalled();
    expect(loads.add).not.toHaveBeenCalled();
    expect(loads.bell).not.toHaveBeenCalled();
    send(field(), "pointerenter");
    send(field(), "focusin");
    await settled();
    expect(mounted.search.mock.calls).toEqual([[undefined, undefined]]);
  });

  it("is mounted at once when someone is already writing in it", async () => {
    const { mounted } = await start({
      before: () => {
        field().value = "Ada";
      },
    });
    await waitFor(() => expect(mounted.search).toHaveBeenCalledOnce());
  });

  it("opens for whoever pressed Ctrl+K before it was there", async () => {
    const { mounted } = await start();
    link().focus();
    expect(press(link(), "k", true).defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(mounted.search).toHaveBeenCalledWith(undefined, link())
    );
  });

  it("takes the focus on a slash", async () => {
    const { mounted } = await start();
    expect(press(document, "/").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field());
    await waitFor(() => expect(mounted.search).toHaveBeenCalled());
  });

  it("does what was asked of it while it loaded", async () => {
    const asked: string[] = [];
    const { mounted } = await start();
    mounted.search.mockImplementation(() => {
      // The island draws its own field and button over the static ones.
      for (const own of [field(), searchButton()]) {
        const drawn = own.cloneNode(true) as HTMLElement;
        const focused = document.activeElement === own;
        own.replaceWith(drawn);
        if (focused) drawn.focus();
      }
      field().addEventListener("keydown", ({ key }) => asked.push(key));
      searchButton().addEventListener("click", () => asked.push("button"));
      return () => undefined;
    });
    field().focus();
    press(field(), "ArrowDown");
    searchButton().click();
    await waitFor(() => expect(asked).toEqual(["button", "ArrowDown"]));
  });

  it("says once that it did not load, and forgets who asked", async () => {
    const { loads, mounted } = await start();
    await settled();
    loads.search.mockRejectedValue(new Error("offline"));
    // Passing over it with the pointer asks for nothing.
    send(field(), "pointerenter");
    await settled();
    expect(failures()).toHaveLength(0);
    for (let tries = 0; tries < 2; tries += 1) {
      press(link(), "k", true);
      await settled();
    }
    expect(failures()).toHaveLength(1);
    loads.search.mockResolvedValue({ mountGlobalPeopleSearch: mounted.search });
    send(field(), "pointerenter");
    await waitFor(() =>
      expect(mounted.search.mock.calls).toEqual([[undefined, undefined]])
    );
  });
});

describe("the buttons that add something", () => {
  const addTask = () => element<HTMLButtonElement>('[data-add="task"]');

  it("load the dialogs on the first press, wherever they stand", async () => {
    const { loads, mounted } = await start();
    expect(addTask().disabled).toBe(false);
    element("main").insertAdjacentHTML(
      "beforeend",
      '<button data-add="contact" data-add-waits disabled>Log contact</button>',
    );
    const later = element<HTMLButtonElement>("main button");
    await waitFor(() => expect(later.disabled).toBe(false));
    expect(loads.add).not.toHaveBeenCalled();
    later.click();
    later.click();
    await waitFor(() => expect(mounted.add).toHaveBeenCalledWith(later));
    expect(loads.add).toHaveBeenCalledOnce();
  });

  it("say so when the dialogs did not load, and try again", async () => {
    const { loads, mounted } = await start();
    loads.add.mockRejectedValueOnce(new Error("offline"));
    addTask().click();
    await waitFor(() => expect(failures()).toHaveLength(1));
    addTask().click();
    await waitFor(() => expect(mounted.add).toHaveBeenCalledWith(addTask()));
  });
});
