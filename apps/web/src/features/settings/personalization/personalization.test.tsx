// @vitest-environment happy-dom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PersonalizationEntry,
  PersonalizationSection,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { revision, workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { Personalization } from "./personalization.tsx";
// Fetched on the first press; at hand here, however busy the machine is.
import "../../../components/ui/action-menu.tsx";
import "./delete-entry.tsx";

const LISTS = "/api/v1/settings/personalization";
const SESSION = {
  "GET /api/v1/session": jsonResponse(workspaceSession()),
};

/** An entry; its name is its ID as well. */
function entry(
  name: string,
  fields: Partial<PersonalizationEntry> = {},
): PersonalizationEntry {
  return {
    canDelete: true,
    id: name,
    isActive: true,
    isDefault: false,
    kind: "named",
    name,
    readOnly: false,
    referenceCount: 0,
    sortOrder: 0,
    updatedAt: revision,
    ...fields,
    capabilities: {
      delete: true,
      disable: true,
      editValue: false,
      rename: true,
      reorder: true,
      replace: true,
      setDefault: false,
      ...fields.capabilities,
    },
  };
}

const listed = (entries: readonly PersonalizationEntry[]) =>
  jsonResponse({
    capabilities: { create: true, editValue: false },
    entries,
    readOnly: entries[0]?.readOnly ?? false,
    status: "ready",
  });

/** Keeps one list the way the server does, for an island to change. */
function serve(
  section: PersonalizationSection,
  first: readonly PersonalizationEntry[],
  routes: ApiRoutes = {},
) {
  let entries = first;
  const api = stubApi({
    ...SESSION,
    [`GET ${LISTS}/${section}`]: () =>
      listed(
        entries.slice().sort((one, other) => one.sortOrder - other.sortOrder),
      ),
    [`POST ${LISTS}/${section}`]: ({ body }) => {
      const made = entry((body as { name: string }).name, body as object);
      entries = [...entries, made];
      return jsonResponse({ entry: made, status: "saved" });
    },
    [`PATCH ${LISTS}/${section}/:id`]: ({ body, params }) => {
      const { expectedUpdatedAt: _seen, ...values } = body as Record<
        string,
        unknown
      >;
      entries = entries.map((each) =>
        each.id === params.id ? { ...each, ...values } : each
      );
      return jsonResponse({ entry: entries[0], status: "saved" });
    },
    [`DELETE ${LISTS}/${section}/:id`]: ({ params }) => {
      entries = entries.filter(({ id }) => id !== params.id);
      return jsonResponse({ id: params.id, status: "deleted" });
    },
    ...routes,
  });
  return { api, entries: () => entries };
}

/** Opens the page and waits for its list, or for the news that it failed. */
async function open(section?: PersonalizationSection): Promise<void> {
  globalThis.history.replaceState(
    null,
    "",
    `/app/settings/personalization${section ? `?section=${section}` : ""}`,
  );
  await renderIsland(<Personalization />);
  await waitFor(() => {
    if (!screen.queryByRole("list") && !screen.queryByRole("alert")) {
      throw new Error("The list is still loading.");
    }
  });
}

const user = userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => user.click(button(name));
const chip = (name: string) => screen.getByRole("link", { name });
const names = (label: string) =>
  within(screen.getByRole("list", { name: label })).getAllByRole("listitem")
    .map((row) =>
      within(row).getByRole("button", { name: /^More for/ })
        .getAttribute("aria-label")!.slice("More for ".length)
    );
async function choose(name: string, item: string): Promise<void> {
  await press(`More for ${name}`);
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.history.replaceState(null, "", "/");
});

describe("lists and labels", () => {
  it("shows another list in place, each with its own address", async () => {
    stubApi({
      ...SESSION,
      [`GET ${LISTS}/contact-method-types`]: listed([entry("Mobile")]),
      [`GET ${LISTS}/tags`]: listed([entry("Family"), entry("Work")]),
    });
    await open();
    expect(names("Contact types")).toEqual(["Mobile"]);
    await user.click(chip("Tags"));
    await waitFor(() => expect(names("Tags")).toEqual(["Family", "Work"]));
    expect(chip("Tags").getAttribute("aria-current")).toBe("true");
    expect(globalThis.location.search).toBe("?section=tags");
    globalThis.history.replaceState(null, "", "?section=contact-method-types");
    act(() => void globalThis.dispatchEvent(new PopStateEvent("popstate")));
    await waitFor(() => expect(names("Contact types")).toEqual(["Mobile"]));
    await expectNoAxeViolations();
  });

  it("asks before words that are not saved go", async () => {
    stubApi({
      ...SESSION,
      [`GET ${LISTS}/activity-types`]: listed([]),
      [`GET ${LISTS}/tags`]: listed([entry("Family")]),
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    await open("tags");
    await press("Add a tag");
    await user.click(chip("Tags"));
    expect(confirm).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Name"), "Climbing");
    await user.click(chip("Activities"));
    globalThis.history.replaceState(null, "", "?section=activity-types");
    act(() => void globalThis.dispatchEvent(new PopStateEvent("popstate")));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(globalThis.location.search).toBe("?section=tags");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value)
      .toBe("Climbing");
    confirm.mockReturnValue(true);
    await user.click(chip("Activities"));
    await screen.findByRole("button", { name: "Add an activity" });
  });

  it("adds an entry behind the others, ready for the next one", async () => {
    const { api } = serve("activity-types", [
      entry("Meal", { sortOrder: 4 }),
    ]);
    await open("activity-types");
    await press("Add an activity");
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    await user.keyboard("  Museum visit {Enter}");
    await waitFor(() =>
      expect(names("Activities")).toEqual(["Meal", "Museum visit"])
    );
    expect(api.bodies()).toEqual([{ name: "Museum visit", sortOrder: 5 }]);
    expect(document.activeElement).toBe(button("Add an activity"));
  });

  it("keeps what was typed when the server refuses it", async () => {
    serve("tags", [entry("Family")], {
      [`POST ${LISTS}/tags`]: problemResponse(409, {
        code: "personalization_duplicate",
      }),
    });
    await open("tags");
    await press("Add a tag");
    await user.type(screen.getByLabelText("Name"), "family{Enter}");
    await screen.findByRole("alert");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value)
      .toBe("family");
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(document.activeElement).toBe(button("Add a tag"));
  });

  it.each<
    readonly [
      section: PersonalizationSection,
      before: PersonalizationEntry,
      item: string,
      change: () => Promise<void>,
      sent: object,
    ]
  >([
    [
      "contact-method-types",
      entry("Work phone", { contactKind: "phone" }),
      "Edit",
      () => user.selectOptions(screen.getByLabelText("Kind"), "im"),
      { contactKind: "im", name: "Work phone" },
    ],
    [
      "relationship-types",
      entry("parent / child", {
        forwardLabel: "parent",
        kind: "relationship-type",
        reverseLabel: "child",
      }),
      "Edit",
      () => user.type(screen.getByLabelText("The other is the"), "ren"),
      { forwardLabel: "parent", reverseLabel: "children" },
    ],
    [
      "reminder-rules",
      entry("7 days before", { daysBefore: 7, kind: "reminder-rule" }),
      "Edit",
      () => user.type(screen.getByLabelText("Days before"), "1"),
      { daysBefore: 71 },
    ],
    [
      "gender-options",
      entry("Woman"),
      "Rename",
      () => user.type(screen.getByLabelText("Name"), "!"),
      { name: "Woman!" },
    ],
  ])(
    "changes an entry of %s where it stands",
    async (section, before, item, change, sent) => {
      const { api } = serve(section, [before]);
      await open(section);
      await choose(before.name, item);
      await change();
      await press("Save");
      await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
      expect(api.bodies()).toEqual([{ ...sent, expectedUpdatedAt: revision }]);
      expect(document.activeElement)
        .toBe(screen.getByRole("button", { name: /^More for/ }));
    },
  );

  it("moves an entry by key and tells the server only what changed", async () => {
    const { entries } = serve("life-event-types", [
      entry("Birth", { sortOrder: 1 }),
      entry("Move", { sortOrder: 2 }),
      entry("Wedding", { sortOrder: 3 }),
    ]);
    await open("life-event-types");
    await choose("Birth", "Move down");
    expect(names("Life events")).toEqual(["Move", "Birth", "Wedding"]);
    await choose("Birth", "Move down");
    await waitFor(() =>
      expect(entries().map(({ id, sortOrder }) => `${id} ${sortOrder}`))
        .toEqual(["Birth 3", "Move 1", "Wedding 2"])
    );
    expect(names("Life events")).toEqual(["Move", "Wedding", "Birth"]);
    expect(document.activeElement).toBe(button("More for Birth"));
    await press("More for Birth");
    expect(
      (await screen.findByRole("menuitem", { name: "Move down" }))
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("puts the order back when it was not saved", async () => {
    serve("activity-types", [
      entry("Meal", { sortOrder: 1 }),
      entry("Sport", { sortOrder: 2 }),
    ], { [`PATCH ${LISTS}/activity-types/:id`]: unreachable });
    await open("activity-types");
    await choose("Sport", "Move up");
    expect((await screen.findByRole("alert")).textContent).toBeTruthy();
    expect(names("Activities")).toEqual(["Meal", "Sport"]);
  });

  it("turns an entry off, and one into the default", async () => {
    const setDefault = {
      capabilities: { ...entry("").capabilities, setDefault: true },
    };
    const { entries } = serve("gender-options", [
      entry("Man", { ...setDefault, sortOrder: 1 }),
      entry("Woman", { ...setDefault, sortOrder: 2 }),
    ]);
    await open("gender-options");
    await choose("Man", "Turn off");
    await waitFor(() => expect(entries()[0]!.isActive).toBe(false));
    await choose("Woman", "Make it the default");
    await waitFor(() => expect(entries()[1]!.isDefault).toBe(true));
    await press("More for Man");
    await screen.findByRole("menuitem", { name: "Turn on" });
  });

  it("hides sections of a person's page with their tick", async () => {
    const { entries } = serve("profile-modules", [
      entry("Pets", {
        capabilities: { ...entry("").capabilities, delete: false },
      }),
    ]);
    await open("profile-modules");
    await user.click(screen.getByRole("checkbox", { name: "Pets" }));
    await waitFor(() => expect(entries()[0]!.isActive).toBe(false));
    expect(screen.getByRole("checkbox", { name: "Pets" }))
      .toHaveProperty("checked", false);
    // The server does not list the tags until they were hidden once.
    const tags = screen.getByRole("checkbox", { name: "Tags" });
    await user.click(tags);
    await waitFor(() =>
      expect(entries()[1]).toMatchObject({ isActive: false, name: "Tags" })
    );
    await waitFor(() => expect(tags).toHaveProperty("checked", false));
    expect(document.activeElement).toBe(tags);
    // Their names, places, and number are the page's own.
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lets a section that someone added go again", async () => {
    const { entries } = serve("profile-modules", [entry("Hobbies")]);
    await open("profile-modules");
    await choose("Hobbies", "Delete");
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(entries()).toEqual([]));
  });

  it("deletes a tag people have once another one takes its place", async () => {
    const { api } = serve("tags", [
      entry("Climbing", { referenceCount: 3 }),
      entry("Family"),
      entry("Sport"),
    ]);
    await open("tags");
    await choose("Climbing", "Delete");
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Delete" }));
    expect(api.calls().filter((call) => call.startsWith("DELETE"))).toEqual([]);
    await user.selectOptions(dialog.getByRole("combobox"), "Sport");
    await user.click(dialog.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(names("Tags")).toEqual(["Family", "Sport"]));
    const { params, url } = api.requests().find(({ method }) =>
      method === "DELETE"
    )!;
    expect(params.id).toBe("Climbing");
    expect(url.searchParams.get("replacementId")).toBe("Sport");
    await waitFor(() =>
      expect(document.activeElement).toBe(button("More for Family"))
    );
  });

  it("says why the last entry of a list has to stay", async () => {
    const detail = "A list keeps at least one entry.";
    serve("contact-method-types", [entry("Mobile")], {
      [`DELETE ${LISTS}/contact-method-types/:id`]: problemResponse(409, {
        code: "personalization_last_entry",
        detail,
      }),
    });
    await open();
    await choose("Mobile", "Delete");
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.queryByRole("combobox")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Delete" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(detail);
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(names("Contact types")).toEqual(["Mobile"]);
  });

  it("only shows a list that is the same for everyone", async () => {
    serve("pet-categories", [
      entry("small_animal", { readOnly: true }),
      entry("dog", { readOnly: true, referenceCount: 1 }),
    ]);
    await open("pet-categories");
    const list = screen.getByRole("list", { name: "Pets" });
    expect(
      within(list).getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["small animal", "dogused once"]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("reads a list again when it did not load", async () => {
    stubApi({
      ...SESSION,
      [`GET ${LISTS}/tags`]: [unreachable, listed([entry("Family")])],
    });
    await open("tags");
    await press("Try again");
    await waitFor(() => expect(names("Tags")).toEqual(["Family"]));
  });
});
