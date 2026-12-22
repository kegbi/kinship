// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type {
  PersonRail,
  ProfileFactOption,
  ProfileFactSectionId,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
} from "../../../testing/api.ts";
import { revision } from "../../../testing/fixtures.ts";
import {
  fact,
  facts,
  openPerson,
  PATH,
  personReady,
} from "../person.test-helper.tsx";

const uuid = (last: number) =>
  `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;
const RECORD = uuid(1);
const MOBILE = { id: uuid(11), kind: "contact-type", name: "Mobile" } as const;
const EMAIL = { id: uuid(12), kind: "contact-type", name: "Email" } as const;
const HOME = { id: uuid(13), kind: "contact-label", name: "Home" } as const;
const ACME = { id: uuid(14), kind: "organization", name: "Acme" } as const;

const url = (section: ProfileFactSectionId) => `${PATH}/facts/${section}`;
/** What a section can be chosen from, and a server that saves what it gets. */
const server = (
  section: ProfileFactSectionId,
  ...options: readonly ProfileFactOption[]
): ApiRoutes => {
  const saved = jsonResponse({
    personUpdatedAt: revision,
    record: { id: RECORD },
    status: "saved",
  });
  return {
    [`GET ${url(section)}`]: jsonResponse({ ...facts().value, options }),
    [`POST ${url(section)}`]: saved,
    [`PUT ${url(section)}/:id`]: saved,
  };
};
const open = (
  rail: Partial<PersonRail>,
  routes: ApiRoutes,
  role?: "member",
) =>
  openPerson({
    answer: () => personReady({ rail }),
    routes,
    ...(role ? { role } : {}),
  });

const field = (name: string) =>
  screen.findByRole<HTMLInputElement>("textbox", { name });
const button = (name: string) => screen.getByRole("button", { name });
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("a way to reach somebody", () => {
  it("knows an email from a number, and asks which goes first when there are two", async () => {
    const page = await open({
      "contact-methods": facts(fact("contact-methods", RECORD, {
        isPrimary: true,
        labelIds: [],
        typeId: MOBILE.id,
        value: "+44 20 7946 0000",
      })),
    }, server("contact-methods", MOBILE, EMAIL, HOME));
    await page.choose("Add a detail", "Phone, email, or profile");
    await page.fill(
      await field("Phone, email, or link"),
      "ada@example.test",
    );
    const kind = screen.getByRole<HTMLSelectElement>("combobox", {
      name: "Kind",
    });
    await waitFor(() => expect(kind.value).toBe(EMAIL.id));
    const first = () => screen.queryByRole("checkbox", { name: /first$/u });
    expect(first()).toBeNull();
    await page.user.selectOptions(kind, MOBILE.id);
    expect(first()).toBeTruthy();
    await page.user.click(screen.getByRole("checkbox", { name: "Home" }));
    await page.user.click(button("Save"));
    await isClosed();
    expect(page.sent(`POST ${url("contact-methods")}`)).toEqual([{
      expectedPersonUpdatedAt: revision,
      isPrimary: false,
      labelIds: [HOME.id],
      section: "contact-methods",
      typeId: MOBILE.id,
      value: "ada@example.test",
    }]);
    // The menu it was opened from has the focus again.
    await waitFor(() =>
      expect(document.activeElement).toBe(button("Add a detail"))
    );
  });

  it("sends nothing while it is empty or its kinds did not load", async () => {
    const page = await open({}, {
      [`GET ${url("contact-methods")}`]: problemResponse(503),
    });
    await page.choose("Add a detail", "Phone, email, or profile");
    const value = await field("Phone, email, or link");
    await page.user.click(button("Save"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Write/u);
    await page.fill(value, "ada@example.test");
    await page.user.click(button("Save"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/didn’t load/u)
    );
    expect(value.value).toBe("ada@example.test");
  });
});

it("changes an address without losing a label that is no longer offered", async () => {
  const gone = uuid(99);
  const page = await open({
    addresses: facts(fact("addresses", RECORD, {
      city: "London",
      isPrimary: true,
      labelIds: [HOME.id, gone],
      street: "12 St James’s Square",
    })),
  }, server("addresses", HOME));
  await page.choose(/London/u, "Edit");
  await page.user.clear(await field("City"));
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PUT ${url("addresses")}/${RECORD}`)).toEqual([{
    expectedPersonUpdatedAt: revision,
    expectedUpdatedAt: revision,
    id: RECORD,
    isPrimary: true,
    labelIds: [HOME.id, gone],
    section: "addresses",
    street: "12 St James’s Square",
  }]);
});

it("points work to a place that is known, and refuses an end before its start", async () => {
  const page = await open({}, server("work", ACME));
  await page.choose("Add a detail", "Work");
  await page.fill(await field("What they do"), "Analyst");
  await page.fill(
    screen.getByRole("combobox", { name: "Where" }),
    "acme",
  );
  await page.user.click(screen.getByRole("checkbox", { name: /now$/u }));
  await page.fill(screen.getByLabelText("Since"), "2020-05-01");
  const until = screen.getByLabelText("Until");
  await page.fill(until, "2019-05-01");
  await page.user.click(button("Save"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/ended/u);
  await page.fill(until, "2021-05-01");
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`POST ${url("work")}`)).toEqual([{
    endOn: "2021-05-01",
    expectedPersonUpdatedAt: revision,
    isCurrent: false,
    organizationId: ACME.id,
    section: "work",
    startOn: "2020-05-01",
    title: "Analyst",
  }]);
});

it("keeps who introduced them when only the story changes", async () => {
  const introducer = uuid(2);
  const page = await open({
    "first-meeting": facts(fact("first-meeting", RECORD, {
      introducedByPersonId: introducer,
      placeText: "At a fair",
    })),
  }, {
    ...server("first-meeting"),
    [`GET /api/v1/people/${introducer}/identity`]: jsonResponse({
      person: {
        givenName: "Jane",
        id: introducer,
        isDeceased: false,
        isPartial: false,
        updatedAt: revision,
      },
      status: "ready",
    }),
  });
  await page.user.click(button("At a fair"));
  await page.fill(await field("What happened"), "It rained");
  expect(button("Remove Jane")).toBeTruthy();
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PUT ${url("first-meeting")}/${RECORD}`)).toEqual([
    expect.objectContaining({
      introducedByPersonId: introducer,
      notes: "It rained",
      placeText: "At a fair",
    }),
  ]);
});

it("asks before it drops what was typed, and before it deletes", async () => {
  let pets = facts(fact("pets", RECORD, { name: "Rex" }));
  const page = await openPerson({
    answer: () => personReady({ rail: { pets } }),
    routes: {
      ...server("pets"),
      [`DELETE ${url("pets")}/${RECORD}`]: () => {
        pets = facts();
        return jsonResponse({ personUpdatedAt: revision, status: "deleted" });
      },
    },
  });
  await page.user.click(button("Rex"));
  const name = await field("Name");
  await page.fill(name, "Rex the dog");
  await page.user.keyboard("{Escape}");
  await screen.findByRole("alertdialog", { name: /^Discard/u });
  await page.user.click(button("Cancel"));
  expect(name.value).toBe("Rex the dog");
  await page.user.click(button("Delete pet"));
  await screen.findByRole("alertdialog", { name: "Delete Rex?" });
  await page.user.click(button("Delete pet"));
  await isClosed();
  expect(page.sent(`DELETE ${url("pets")}/${RECORD}`)).toEqual([{
    expectedPersonUpdatedAt: revision,
    expectedUpdatedAt: revision,
    section: "pets",
  }]);
  // The line it was opened from is gone.
  await waitFor(() =>
    expect(document.activeElement).toBe(button("Add a detail"))
  );
});

describe("tags", () => {
  const TAGS = "GET /api/v1/people/tag-options";
  const NEW = "POST /api/v1/settings/personalization/tags";
  const chess = { id: uuid(21), name: "Chess" };
  const none = jsonResponse({ options: [], status: "ready" });

  it("makes a new tag once, though putting it on failed the first time", async () => {
    const page = await open({}, {
      [TAGS]: none,
      [NEW]: jsonResponse({ entry: chess, status: "created" }, 201),
      [`POST ${url("tags")}`]: [
        problemResponse(409, { code: "profile_fact_stale" }),
        jsonResponse({
          personUpdatedAt: revision,
          record: { id: RECORD },
          status: "saved",
        }),
      ],
    });
    await page.choose("Add a detail", "Tags");
    await page.user.click(await screen.findByRole("button", { name: "Tag" }));
    await page.fill(
      await screen.findByRole("combobox", { name: "Tag" }),
      "Chess",
    );
    await page.user.click(await screen.findByRole("option", { name: "Chess" }));
    await page.user.keyboard("{Tab}");
    await page.user.click(button("Save"));
    await screen.findByRole("alert");
    await page.user.click(button("Save"));
    await isClosed();
    expect(page.sent(NEW)).toEqual([{ name: "Chess" }]);
    expect(page.sent(`POST ${url("tags")}`).map(({ tagIds }) => tagIds))
      .toEqual([[chess.id], [chess.id]]);
  });

  it("puts on the tag that is here already when a new one says the same", async () => {
    const friends = { id: uuid(22), name: "Café friends" };
    const page = await open({}, {
      [TAGS]: ({ url }) =>
        jsonResponse({
          options: url.searchParams.get("search") === "friends"
            ? [friends]
            : [],
          status: "ready",
        }),
      [NEW]: problemResponse(409, { code: "personalization_duplicate" }),
      [`POST ${url("tags")}`]: jsonResponse({
        personUpdatedAt: revision,
        record: { id: RECORD },
        status: "saved",
      }),
    });
    await page.choose("Add a detail", "Tags");
    await page.user.click(await screen.findByRole("button", { name: "Tag" }));
    await page.fill(
      await screen.findByRole("combobox", { name: "Tag" }),
      "café-friends",
    );
    await page.user.click(await screen.findByRole("option"));
    await page.user.keyboard("{Tab}");
    await page.user.click(button("Save"));
    await isClosed();
    expect(page.sent(`POST ${url("tags")}`)[0]?.tagIds).toEqual([friends.id]);
  });

  it("offers a new tag only to who may add one to the workspace", async () => {
    const page = await open({}, { [TAGS]: none }, "member");
    await page.choose("Add a detail", "Tags");
    await page.user.click(await screen.findByRole("button", { name: "Tag" }));
    await page.fill(
      await screen.findByRole("combobox", { name: "Tag" }),
      "Chess",
    );
    await screen.findByText("No tag by that name.");
    expect(screen.queryByRole("option")).toBeNull();
  });
});
