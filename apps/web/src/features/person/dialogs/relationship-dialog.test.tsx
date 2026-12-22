// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { RelationshipWithDisplay } from "../../../../../../packages/contracts/generated/auth-client.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
} from "../../../testing/api.ts";
import { ids, revision } from "../../../testing/fixtures.ts";
import {
  openPerson,
  PATH,
  personReady,
  ready,
  relative,
} from "../person.test-helper.tsx";

const uuid = (last: number) =>
  `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;
const JANE = uuid(1);
const PARENT = uuid(31);
const FRIEND = uuid(32);
const TYPES = {
  "GET /api/v1/relationship-types": jsonResponse({
    options: [
      {
        archived: false,
        forwardLabel: "parent",
        id: PARENT,
        reverseLabel: "child",
      },
      {
        archived: false,
        forwardLabel: "friend",
        id: FRIEND,
        reverseLabel: "friend",
      },
    ],
    selected: [],
    status: "ready",
  }),
};
const PEOPLE = {
  "GET /api/v1/people": jsonResponse({
    lifecycle: "active",
    people: [{ familyName: "Doe", givenName: "Jane", id: JANE, tags: [] }],
    status: "ready",
  }),
};
const saved = jsonResponse({ status: "created" }, 201);

function open(
  routes: ApiRoutes,
  answer: () => readonly RelationshipWithDisplay[] = () => [],
) {
  return openPerson({
    answer: () =>
      personReady({
        rail: {
          relationships: ready({
            list: { relationships: answer(), status: "ready" },
            types: { options: [], selected: [], status: "ready" },
          }),
        },
      }),
    routes: { ...TYPES, ...routes },
  });
}

type Page = Awaited<ReturnType<typeof open>>;

/** Finds `name` in the list and says what they are to Ada. */
async function fill(page: Page, name: string, option: RegExp, word: string) {
  await page.choose("Add a detail", "Family or friend");
  await page.user.click(
    await screen.findByRole("button", { name: "Choose or add someone" }),
  );
  await page.fill(
    await screen.findByRole("combobox", {
      name: "Choose or add someone",
    }),
    name,
  );
  await page.user.click(await screen.findByRole("option", { name: option }));
  const words = screen.getByRole("combobox", { name: "Who they are to Ada" });
  await within(words).findByRole("option", { name: word });
  await page.user.selectOptions(words, word);
}
const save = (page: Page) =>
  page.user.click(screen.getByRole("button", { name: "Save" }));
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

it("writes a word that only reads the other way round from the other person", async () => {
  const page = await open({
    ...PEOPLE,
    [`POST /api/v1/people/${JANE}/relationships`]: saved,
  });
  await fill(page, "Jane", /Jane Doe/u, "Child");
  await save(page);
  await isClosed();
  expect(page.sent(`POST /api/v1/people/${JANE}/relationships`)).toEqual([
    { relationshipTypeId: PARENT, targetPersonId: ids.person },
  ]);
});

it("adds somebody new by the name that was typed, a second of the same name only when told so", async () => {
  const line = `POST ${PATH}/relationships/related-person`;
  const page = await open({
    ...PEOPLE,
    [line]: [
      problemResponse(409, { code: "related_person_possible_duplicate" }),
      saved,
    ],
  });
  await fill(page, "Joe Bloggs", /Joe Bloggs/u, "Friend");
  await save(page);
  expect((await screen.findByRole("alert")).textContent).toMatch(/Joe Bloggs/u);
  await save(page);
  await isClosed();
  const person = { familyName: "Bloggs", givenName: "Joe", isPartial: false };
  expect(page.sent(line)).toEqual([
    { person, relationshipTypeId: FRIEND },
    {
      person: { ...person, duplicateOverride: true },
      relationshipTypeId: FRIEND,
    },
  ]);
});

it("does not add somebody twice when only the link to them failed", async () => {
  const people = "POST /api/v1/people";
  const line = `POST /api/v1/people/${JANE}/relationships`;
  const page = await open({
    ...PEOPLE,
    [people]: jsonResponse({ person: { id: JANE }, status: "created" }, 201),
    [line]: [problemResponse(503), saved],
  });
  await fill(page, "Joe Bloggs", /Joe Bloggs/u, "Child");
  await save(page);
  await screen.findByRole("alert");
  await save(page);
  await isClosed();
  expect(page.sent(people)).toHaveLength(1);
  expect(page.sent(line)).toHaveLength(2);
});

it("changes the word from where it was written, and removes only the link", async () => {
  let family = [relative(JANE, "Jane Doe", "child", {
    reversed: true,
    typeId: PARENT,
  })];
  const line = `${PATH}/relationships/${JANE}`;
  const page = await open({
    [`PATCH ${line}`]: () => {
      family = [relative(JANE, "Jane Doe", "friend", {
        reversed: true,
        typeId: FRIEND,
      })];
      return jsonResponse({ status: "updated" });
    },
    [`DELETE ${line}`]: () => {
      family = [];
      return jsonResponse({ status: "deleted" });
    },
  }, () => family);
  await page.user.click(screen.getByRole("button", { name: /^child:/u }));
  const words = await screen.findByRole("combobox", {
    name: "Who they are to Ada",
  });
  await within(words).findByRole("option", { name: "Friend" });
  await page.user.selectOptions(words, "Friend");
  await save(page);
  await isClosed();
  expect(page.sent(`PATCH ${line}`)).toEqual([
    { expectedUpdatedAt: revision, relationshipTypeId: FRIEND },
  ]);
  await page.user.click(screen.getByRole("button", { name: /^friend:/u }));
  await page.user.click(await screen.findByRole("button", { name: "Remove" }));
  const question = within(await screen.findByRole("alertdialog"));
  await page.user.click(question.getByRole("button", { name: "Remove" }));
  await isClosed();
  expect(page.sent(`DELETE ${line}`)).toEqual([
    { expectedUpdatedAt: revision },
  ]);
  await waitFor(() =>
    expect(document.activeElement)
      .toBe(screen.getByRole("button", { name: "Add a detail" }))
  );
});
