// @vitest-environment happy-dom

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type {
  PeopleDirectoryPage,
  PeopleDirectoryPerson,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiHandler,
  type ApiRoutes,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { drawShell, mountSettled } from "../../../testing/render.tsx";
import { TOAST_REGION } from "../../../testing/shell.ts";
import { CONTACT_CHANGED_EVENT } from "../../add/events.ts";
import { mountPeople } from "./people-page.tsx";

const PEOPLE = "GET /api/v1/people";
const BULK = "POST /api/v1/people/bulk";

const id = (end: number) =>
  `00000000-0000-4000-8000-${String(end).padStart(12, "0")}`;
const person = (
  end: number,
  givenName: string,
  parts: Partial<PeopleDirectoryPerson> = {},
): PeopleDirectoryPerson => ({
  givenName,
  id: id(end),
  isPartial: false,
  isStarred: false,
  lifecycle: "active",
  tagCount: 0,
  tags: [],
  ...parts,
});
const ada = person(1, "Ada", { description: "Wrote the first program" });
const alan = person(2, "Alan");
const grace = person(3, "Grace");

const list = (
  people: readonly PeopleDirectoryPerson[],
  rest: Partial<PeopleDirectoryPage> = {},
) =>
  jsonResponse({
    lifecycle: "active",
    people,
    reachOutCount: 0,
    status: "ready",
    total: people.length,
    ...rest,
  });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-21T12:00:00Z"),
    shouldAdvanceTime: true,
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  onTestFinished(() => {
    vi.useRealTimers();
    globalThis.history.replaceState(null, "", "/");
  });
});

/** The People page as its static page mounts it, at `address`. */
async function open(
  routes: ApiRoutes,
  { address = "/app/people", which = "active" } = {},
) {
  globalThis.history.replaceState(null, "", address);
  const api = stubApi({
    "GET /api/v1/people/duplicates": jsonResponse({
      pairs: [],
      status: "ready",
      truncated: false,
    }),
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    ...routes,
  });
  drawShell(
    `${TOAST_REGION}<main id="main-content" tabindex="-1"><div data-people="${which}"></div></main>`,
  );
  await mountSettled(() => mountPeople());
  const user = userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
  });
  /** What the list was asked, newest last. */
  const asked = () =>
    api.requests().filter(({ url }) => url.pathname === "/api/v1/people")
      .map(({ url }) => Object.fromEntries(url.searchParams));
  return { api, asked, user };
}

const names = () =>
  screen.getAllByRole("link", { name: /^(Ada|Alan|Grace)$/ })
    .map(({ textContent }) => textContent);

describe("PEOPLE-002 finding a person", () => {
  it("lists everybody with the way to them, and how many they are", async () => {
    await open({ [PEOPLE]: list([ada, alan, grace]) });
    expect(screen.getByRole("heading", { level: 1, name: "People 3" }))
      .toBeTruthy();
    const table = screen.getByRole("table", { name: "People" });
    const [, first] = within(table).getAllByRole("row");
    expect(within(first!).getByRole("link", { name: "Ada" }))
      .toHaveProperty("pathname", `/app/people/${ada.id}`);
    expect(first!.textContent).toContain("Wrote the first program");
    await expectNoAxeViolations();
  });

  it("finds by name as it is typed, and offers to add whom it does not find", async () => {
    const search: ApiHandler = ({ url }) =>
      list(url.searchParams.has("search") ? [] : [ada, alan]);
    const { asked, user } = await open({ [PEOPLE]: search });
    await user.type(
      screen.getByRole("searchbox", { name: "Find by name" }),
      "Zelda Fitz",
    );
    const add = await screen.findByRole("link", { name: "Add “Zelda Fitz”" });
    expect(add.getAttribute("href"))
      .toBe("/app/people/new?givenName=Zelda&familyName=Fitz");
    expect(asked().at(-1)).toMatchObject({ search: "Zelda Fitz" });
    expect(globalThis.location.search).toBe("?search=Zelda+Fitz");
  });

  it("narrows the list to those whose turn it is, and back to everyone", async () => {
    const turn: ApiHandler = ({ url }) =>
      list(url.searchParams.has("reachOut") ? [grace] : [ada, grace], {
        reachOutCount: 1,
      });
    const { asked, user } = await open({ [PEOPLE]: turn });
    const chip = screen.getByRole("button", { name: "Time to reach out 1" });
    await user.click(chip);
    await waitFor(() => expect(names()).toEqual(["Grace"]));
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(asked().at(-1)).toMatchObject({ reachOut: "true" });
    await user.click(screen.getByRole("button", { name: "Everyone" }));
    await waitFor(() => expect(names()).toEqual(["Ada", "Grace"]));
  });

  it("says so when the list does not load, and tries again", async () => {
    const { user } = await open({
      [PEOPLE]: [problemResponse(503), list([ada])],
    });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(names()).toEqual(["Ada"]));
  });

  it("says so when what it shows may be out of date", async () => {
    const { user } = await open({
      [PEOPLE]: [list([ada, alan]), unreachable, list([alan])],
    });
    act(() => {
      globalThis.dispatchEvent(new Event(CONTACT_CHANGED_EVENT));
    });
    const told = within(await screen.findByRole("alert"));
    expect(names()).toEqual(["Ada", "Alan"]);
    await user.click(told.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(names()).toEqual(["Alan"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the next people, and starts over once its place in the list is lost", async () => {
    const { asked, user } = await open({
      [PEOPLE]: [
        list([ada], { nextCursor: "one", total: 3 }),
        problemResponse(409, { code: "stale_cursor" }),
        list([ada], { nextCursor: "two", total: 3 }),
        list([alan], { nextCursor: "three" }),
        list([grace]),
      ],
    });
    const more = screen.getByRole("button", { name: "Show more people" });
    await user.click(more);
    await waitFor(() => expect(names()).toEqual(["Ada", "Alan"]));
    await user.click(more);
    await waitFor(() => expect(names()).toEqual(["Ada", "Alan", "Grace"]));
    expect(asked().map(({ cursor }) => cursor)).toEqual([
      undefined,
      "one",
      undefined,
      "two",
      "three",
    ]);
  });

  it("follows what is written down about somebody", async () => {
    await open({
      [PEOPLE]: [
        list([ada]),
        list([{ ...ada, lastContactAt: "2026-12-21T09:00:00Z" }]),
      ],
    });
    expect(screen.getByRole("cell", { name: "Never" })).toBeTruthy();
    act(() => {
      globalThis.dispatchEvent(new Event(CONTACT_CHANGED_EVENT));
    });
    expect(await screen.findByRole("cell", { name: "today" })).toBeTruthy();
  });
});

describe("PEOPLE-009 several people at once", () => {
  /** Everybody is `done`, but for those it is told about. */
  const outcome = (
    told: Readonly<Record<string, "failed" | "unchanged">> = {},
  ): ApiHandler =>
  ({ body }) => {
    const { personIds } = body as { readonly personIds: readonly string[] };
    const results = personIds.map((personId) => {
      const outcome = told[personId] ?? ("done" as const);
      return {
        ...(outcome === "failed" ? { code: "stale" } : {}),
        outcome,
        personId,
      };
    });
    const summary = { done: 0, failed: 0, skipped: 0, unchanged: 0 };
    for (const { outcome } of results) summary[outcome] += 1;
    return jsonResponse({ results, status: "applied", summary });
  };

  it("archives them, and brings back whom it archived when that was a mistake", async () => {
    const { api, user } = await open({
      // Somebody else had archived Alan already.
      [BULK]: outcome({ [alan.id]: "unchanged" }),
      [PEOPLE]: list([ada, alan, grace]),
    });
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(
      await screen.findByRole("checkbox", { name: "Choose everybody shown" }),
    );
    expect(await screen.findByText("3 chosen")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Archive" }));
    await waitFor(() =>
      expect(document.activeElement)
        .toBe(screen.getByRole("button", { name: "Select" }))
    );
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.bodies()).toEqual([
        { action: "archive", personIds: [ada.id, alan.id, grace.id] },
        { action: "restore", personIds: [ada.id, grace.id] },
      ])
    );
  });

  it("keeps whom it could not reach chosen, and says why", async () => {
    const { user } = await open({
      [BULK]: outcome({ [alan.id]: "failed" }),
      [PEOPLE]: list([ada, alan]),
    });
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(
      await screen.findByRole("checkbox", { name: "Choose everybody shown" }),
    );
    await user.click(screen.getByRole("button", { name: "Archive" }));
    const told = await screen.findByRole("alert");
    expect(
      within(told).getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["Alan: changed by someone else just now"]);
    expect(screen.getByText("1 chosen")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("begins nothing else while an act is on its way", async () => {
    const held = deferred<Response>();
    const { user } = await open({
      [BULK]: held.promise,
      [PEOPLE]: list([ada, alan]),
    });
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(screen.getByRole("checkbox", { name: "Ada" }));
    const more = await screen.findByRole<HTMLButtonElement>("button", {
      name: "More",
    });
    await user.click(screen.getByRole("button", { name: "Archive" }));
    expect(more.disabled).toBe(true);
    // Who is chosen stays as it is, and so does choosing.
    await user.click(screen.getByRole("checkbox", { name: "Alan" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.keyboard("{Escape}");
    expect(screen.getByText("1 chosen")).toBeTruthy();
    held.resolve(problemResponse(503));
    await screen.findByRole("alert");
    expect(more.disabled).toBe(false);
    await user.click(screen.getByRole("checkbox", { name: "Alan" }));
    expect(screen.getByText("2 chosen")).toBeTruthy();
  });

  const updatedAt = "2026-12-01T00:00:00.000000Z";
  const IMPACT: ApiRoutes = {
    "GET /api/v1/people/:id/deletion-impact": ({ params }) =>
      jsonResponse({
        impact: {
          confirmation: "Ada",
          dependentRecordPolicy: "retained",
          person: { id: params["id"], updatedAt },
        },
        status: "ready",
      }),
  };
  /** Chooses Ada, and opens the question whether to delete them. */
  const askToDelete = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(screen.getByRole("checkbox", { name: "Ada" }));
    await user.click(await screen.findByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Delete Ada?" }),
    );
    const sure = dialog.getByRole("button", { name: "Delete 1 person" });
    return { dialog, sure };
  };

  it("deletes them once the word is written, by what was read before", async () => {
    const { api, user } = await open({
      ...IMPACT,
      "DELETE /api/v1/people/:id": ({ params }) =>
        jsonResponse({
          next: "/app/people",
          personId: params["id"],
          status: "deleted",
        }),
      [PEOPLE]: list([ada, alan]),
    });
    const { dialog, sure } = await askToDelete(user);
    await user.click(sure);
    expect(api.bodies()).toEqual([]);
    await user.type(dialog.getByRole("textbox"), "Delete");
    await user.click(sure);
    await waitFor(() =>
      expect(api.bodies()).toEqual([
        { confirmation: "Ada", expectedUpdatedAt: updatedAt },
      ])
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("looks again when nobody knows whether they are gone", async () => {
    const { user } = await open({
      ...IMPACT,
      "DELETE /api/v1/people/:id": unreachable,
      [PEOPLE]: [list([ada, alan]), list([alan])],
    });
    const { dialog, sure } = await askToDelete(user);
    await user.type(dialog.getByRole("textbox"), "delete");
    await user.click(sure);
    expect((await screen.findByRole("alert")).textContent).toContain("Ada");
    await waitFor(() =>
      expect(screen.queryByRole("checkbox", { name: "Ada" })).toBeNull()
    );
    expect(screen.getByText("Choose people")).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("checkbox", { name: "Choose everybody shown" }),
    );
  });
});
