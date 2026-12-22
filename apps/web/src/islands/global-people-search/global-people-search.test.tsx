// @vitest-environment happy-dom

import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ResolvedMemberPreferences,
  SessionContext,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  type StubbedApi,
} from "../../testing/api.ts";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import { ids, preferences, workspaceSession } from "../../testing/fixtures.ts";
import {
  drawShell,
  element,
  mountPending,
  mountSettled,
} from "../../testing/render.tsx";
import { shellMarkup } from "../../testing/shell.ts";
import { SEARCH_DEBOUNCE_MS } from "./global-people-search.tsx";
import { mountGlobalPeopleSearch } from "./mount.tsx";

const SESSION = "GET /api/v1/session";
const SEARCH = "GET /api/v1/search";

interface Person {
  readonly archived?: boolean;
  readonly familyName: string;
  readonly givenName: string;
  readonly id: string;
  readonly nickname?: string;
}

const ada: Person = {
  familyName: "Lovelace",
  givenName: "Ada",
  id: "00000000-0000-4000-8000-000000000101",
  nickname: "Countess",
};
const grace: Person = {
  archived: true,
  familyName: "Hopper",
  givenName: "Grace",
  id: "00000000-0000-4000-8000-000000000102",
};

/** What a search answers: people, and the other groups by their kind. */
function found(
  people: readonly Person[] = [],
  others: Readonly<Record<string, readonly unknown[]>> = {},
  unavailable = false,
) {
  return jsonResponse({
    groups: [
      {
        kind: "people",
        results: people.map((person) => ({
          ...person,
          href: `/app/people/${person.id}`,
          kind: "person",
        })),
      },
      ...["notes", "activities", "journal-posts", "tasks"].map((kind) => ({
        kind,
        results: others[kind] ?? [],
        ...(unavailable ? { unavailable } : {}),
      })),
    ],
    query: "",
    status: "ready",
  });
}

const session = (
  role: SessionContext["member"]["role"] = "member",
  saved: Partial<ResolvedMemberPreferences> = {},
) =>
  jsonResponse({
    ...workspaceSession({ member: { id: ids.member, role } }),
    preferences: preferences(saved),
  });

/** The page's header before the palette is there, and somewhere to press. */
function drawHeader(): void {
  drawShell(shellMarkup(
    '<main id="main-content"><button id="elsewhere">Elsewhere</button><textarea aria-label="Note"></textarea></main>',
  ));
  element("#protected-shell").hidden = false;
}

async function open(
  answers: {
    readonly recent?: Response;
    readonly results?: Response;
    readonly session?: Response;
  } = {},
) {
  const api = stubApi({
    [SESSION]: answers.session ?? session(),
    [`${SEARCH}?q=`]: answers.recent ?? found(),
    [SEARCH]: answers.results ?? found(),
  });
  drawHeader();
  const navigate = vi.fn();
  await mountSettled(() => Promise.resolve(mountGlobalPeopleSearch(navigate)));
  return { api, navigate };
}

const user = userEvent.setup();
const field = () =>
  screen.getByRole<HTMLInputElement>("combobox", { name: "Search" });
const button = () => screen.getByRole("button", { name: "Search" });
const palette = () => screen.queryByRole("dialog", { name: "Search" });
const options = () =>
  screen.queryAllByRole("option").map((option) =>
    option.querySelector("strong")!.textContent
  );
const active = () =>
  document.getElementById(field().getAttribute("aria-activedescendant") ?? "")
    ?.querySelector("strong")?.textContent;
const searches = (api: StubbedApi) =>
  api.requests().filter(({ url }) => url.pathname === "/api/v1/search");

/** Types words and lets the pause that starts a search pass. */
async function search(words: string): Promise<void> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  fireEvent.change(field(), { target: { value: words } });
  await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS));
  vi.useRealTimers();
}

beforeEach(() => sessionStorage.clear());

describe("opening and closing the search", () => {
  it("shows the people opened last, and asks for them once", async () => {
    const { api } = await open({ recent: found([ada, grace]) });
    await user.click(button());
    await waitFor(() =>
      expect(options()).toEqual(["Ada Lovelace “Countess”", "Grace Hopper"])
    );
    expect(screen.getAllByRole("option")[1]!.textContent).toContain("Archived");
    await expectNoAxeViolations();
    await user.click(screen.getByRole("button", { name: "Close search" }));
    await waitFor(() => expect(palette()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button()));
    await user.click(button());
    expect(options()).toHaveLength(2);
    expect(searches(api)).toHaveLength(1);
  });

  it("opens from anywhere with Ctrl+K and hands the focus back", async () => {
    await open();
    element("#elsewhere").focus();
    await user.keyboard("{Control>}k{/Control}");
    expect(palette()).not.toBeNull();
    expect(document.activeElement).toBe(field());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(palette()).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(element("#elsewhere"))
    );
  });

  it("goes to the field with a slash, unless the member is writing", async () => {
    await open();
    await user.click(screen.getByRole("textbox", { name: "Note" }));
    await user.keyboard("/");
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "Note" }),
    );
    element("#elsewhere").focus();
    await user.keyboard("/");
    expect(document.activeElement).toBe(field());
    expect(palette()).toBeNull();
  });

  it("opens as soon as something is typed, and leaves an empty field", async () => {
    await open();
    await user.type(field(), "Ad");
    expect(palette()).not.toBeNull();
    expect(field().value).toBe("Ad");
    expect(document.activeElement).toBe(field());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(palette()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(field().value).toBe("");
  });

  it("takes over what was typed and focused before it was there", async () => {
    stubApi({ [SEARCH]: found([ada]), [SESSION]: session() });
    drawHeader();
    const before = element<HTMLInputElement>("#global-people-search-input");
    before.focus();
    before.value = "> log";
    await mountSettled(() => Promise.resolve(mountGlobalPeopleSearch(vi.fn())));
    expect(document.activeElement).toBe(field());
    expect(options()).toEqual(["Log contact"]);
  });

  it.each(["combobox", "button"] as const)(
    "gives the focus back to its own %s after Ctrl+K on the one it replaced",
    async (role) => {
      stubApi({ [SEARCH]: found(), [SESSION]: session() });
      drawHeader();
      const before = screen.getByRole(role, { name: "Search" });
      before.focus();
      await mountSettled(() =>
        Promise.resolve(mountGlobalPeopleSearch(vi.fn(), before))
      );
      expect(palette()).not.toBeNull();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(palette()).toBeNull());
      const now = screen.getByRole(role, { name: "Search" });
      expect(now).not.toBe(before);
      await waitFor(() => expect(document.activeElement).toBe(now));
    },
  );

  it.each([
    ["fills in once the session is there", session(), [
      "Ada Lovelace “Countess”",
    ]],
    ["closes when there is no session", problemResponse(503), undefined],
  ])("opens before the session is known, and %s", async (_, answer, shown) => {
    const held = deferred<Response>();
    stubApi({ [SEARCH]: found([ada]), [SESSION]: held.promise });
    drawHeader();
    void mountPending(() => Promise.resolve(mountGlobalPeopleSearch(vi.fn())));
    await user.click(button());
    expect(palette()).not.toBeNull();
    held.resolve(answer);
    await act(() => held.promise);
    await waitFor(() =>
      expect(palette() ? options() : undefined).toEqual(shown)
    );
  });
});

describe("searching", () => {
  it("searches once the member pauses, and never shows a late answer", async () => {
    const { api } = await open();
    const late = deferred<Response>();
    api.route(`${SEARCH}?q=Gr`, late.promise);
    api.route(`${SEARCH}?q=Grace`, found([grace]));
    await user.type(field(), "G");
    expect(searches(api)).toHaveLength(0);
    await search("Gr");
    await search("Grace");
    late.resolve(found([ada]));
    await act(() => late.promise);
    expect(options()).toEqual(["Grace Hopper", "Add “Grace” as a new person"]);
    const [first, second] = searches(api);
    expect(first!.init?.signal?.aborted).toBe(true);
    expect(second!.init?.signal?.aborted).toBe(false);
  });

  it("moves with the arrow keys, around the ends, and opens with Enter", async () => {
    const { navigate } = await open({ results: found([ada, grace]) });
    await search("a");
    await waitFor(() => expect(active()).toBe("Ada Lovelace “Countess”"));
    await user.keyboard("{ArrowUp}");
    await waitFor(() => expect(active()).toBe("Add “a” as a new person"));
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await waitFor(() => expect(active()).toBe("Grace Hopper"));
    await user.keyboard("{Enter}");
    expect(navigate).toHaveBeenCalledWith(`/app/people/${grace.id}`);
    await waitFor(() => expect(palette()).toBeNull());
  });

  it("follows the member’s order of names and people", async () => {
    const { api } = await open({
      results: found([ada]),
      session: session("member", {
        contactNameOrder: "family_given_nickname",
        contactSortOrder: "family_name_asc",
      }),
    });
    // Whichever way the name is written, they are not offered a second time.
    for (const words of ["Ada Lovelace", "lovelace ada", "Countess"]) {
      await search(words);
      expect(options()).toEqual(["Lovelace Ada “Countess”"]);
    }
    expect(searches(api)[0]!.url.searchParams.get("sort")).toBe("family-name");
  });

  it("offers to add someone it does not know, and what the words may mean", async () => {
    const { navigate } = await open();
    await search("task");
    expect(options()).toEqual([
      "Add “task” as a new person",
      "Add task",
      "Tasks",
    ]);
    await search("Marie Ada Dupont");
    await user.click(screen.getByRole("option", { name: /Marie Ada Dupont/ }));
    expect(navigate).toHaveBeenCalledWith(
      "/app/people/new?givenName=Marie&familyName=Ada+Dupont",
    );
  });

  it("lists what it found under each kind, with the words marked", async () => {
    const about = { archived: false, id: ada.id, name: "Ada Lovelace" };
    const { navigate } = await open({
      results: found([], {
        activities: [{
          href: `/app/people/${ada.id}?section=activities`,
          id: "a",
          kind: "activity",
          person: about,
          snippet: "Rowed down the River",
          title: "A long walk",
        }],
        "journal-posts": [{
          href: "/app/journal/j",
          id: "j",
          kind: "journal-post",
          snippet: "A quiet <b>river</b> evening",
        }],
        tasks: [{
          href: "/app/tasks",
          id: "t",
          kind: "task",
          person: { ...about, archived: true },
          snippet: "Book the river cruise",
          title: "Book the river cruise",
        }],
      }),
    });
    await search("river");
    const [metUp, journal, tasks] = ["Met up", "Journal", "Tasks"].map((name) =>
      within(screen.getByRole("group", { name })).getByRole("option")
    );
    expect(metUp!.textContent).toBe(
      "A long walkAda LovelaceRowed down the River",
    );
    expect(metUp!.querySelector("mark")?.textContent).toBe("River");
    expect(journal!.textContent).toContain("A quiet <b>river</b> evening");
    // The title already says it all, so the words are not there twice.
    expect(tasks!.textContent).toBe(
      "Book the river cruiseAda LovelaceArchived",
    );
    await user.click(journal!);
    expect(navigate).toHaveBeenCalledWith("/app/journal/j");
  });

  it("says so when search, or a part of it, does not answer", async () => {
    const { api } = await open({ results: found([ada], {}, true) });
    await search("Ada");
    expect(options()).toContain("Ada Lovelace “Countess”");
    expect(palette()!.textContent).toMatch(/Some results are missing/);
    api.route(SEARCH, problemResponse(503));
    await search("Ada L");
    expect(options()).toEqual([]);
    expect(palette()!.textContent).toMatch(/Search isn’t working/);
  });
});

describe("the commands after >", () => {
  const settings = () =>
    options().filter((name) => name?.startsWith("Settings: "));

  it("lists what the member may do, without asking the server", async () => {
    const { api } = await open();
    fireEvent.change(field(), { target: { value: ">" } });
    expect(options().slice(0, 4)).toEqual([
      "Log contact",
      "Add person",
      "Add task",
      "Add reminder",
    ]);
    expect(settings()).toEqual([
      "Settings: Profile",
      "Settings: Preferences",
      "Settings: Security",
    ]);
    // "pref" on a Russian keyboard.
    fireEvent.change(field(), { target: { value: "> зкуа" } });
    expect(options()).toEqual(["Settings: Preferences"]);
    fireEvent.change(field(), { target: { value: "> zzz" } });
    expect(options()).toEqual([]);
    expect(searches(api)).toHaveLength(0);
  });

  it.each([["admin", false], ["owner", true]] as const)(
    "offers the settings an %s may open",
    async (role, danger) => {
      await open({ session: session(role) });
      fireEvent.change(field(), { target: { value: ">" } });
      expect(settings()).toContain("Settings: Members");
      expect(settings().some((name) => name?.includes("delete"))).toBe(danger);
    },
  );

  it("opens the Add dialog once the palette is gone", async () => {
    await open();
    const add = element<HTMLButtonElement>('#add-menu [data-add="task"]');
    add.disabled = false;
    const pressed = vi.fn(() => expect(palette()).toBeNull());
    add.addEventListener("click", pressed);
    fireEvent.change(field(), { target: { value: "> add task" } });
    await user.keyboard("{Enter}");
    await waitFor(() => expect(pressed).toHaveBeenCalledOnce());
  });
});
