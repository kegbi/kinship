// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { PersonRail } from "../../../../../packages/contracts/generated/auth-client.ts";
import { jsonResponse, problemResponse } from "../../testing/api.ts";
import { revision } from "../../testing/fixtures.ts";
import { headingOf } from "./focus.ts";
import {
  fact,
  facts,
  openPerson,
  PATH,
  personRail,
  personReady,
  relative,
} from "./person.test-helper.tsx";
import { PERSON_SECTIONS } from "./sections.ts";

const uuid = (last: number) =>
  `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;
const block = (name: string) => within(screen.getByRole("region", { name }));

it.each(PERSON_SECTIONS.filter(({ block }) => block !== "audit"))(
  "a link to $id leads to its block, with nothing in it or turned off",
  async ({ block, id, title, visibilityKey }) => {
    const rail = personRail();
    await openPerson({
      answer: () =>
        personReady({
          person: visibilityKey
            ? { profileSections: [{ id: visibilityKey, status: "hidden" }] }
            : {},
          rail: visibilityKey && visibilityKey in rail
            ? { [visibilityKey]: { status: "hidden" } } as Partial<PersonRail>
            : {},
        }),
      section: id,
    });
    if (block === "audit") return;
    expect(headingOf(block)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(headingOf(block)));
    expect(screen.queryByText(`“${title}” is turned off in this workspace.`))
      .toEqual(visibilityKey ? expect.anything() : null);
  },
);

it("a link to what is not planned for somebody archived leads to their name", async () => {
  await openPerson({
    answer: () => personReady({ archived: true }),
    section: "tasks",
  });
  await waitFor(() => expect(document.activeElement).toBe(headingOf("head")));
});

it("a link to the summary of changes leads to the page that has them", async () => {
  const go = vi.spyOn(globalThis.location, "replace")
    .mockImplementation(() => undefined);
  await openPerson({ section: "audit-summary" });
  expect(go).toHaveBeenCalledWith(expect.stringMatching(/\/audit$/u));
});

it("says what did not load, and reads it again when asked", async () => {
  let pets: PersonRail["pets"] = { status: "unavailable" };
  const page = await openPerson({
    answer: () =>
      personReady({ rail: { pets, relationships: { status: "forbidden" } } }),
  });
  expect(block("Family and friends").queryByRole("button")).toBeNull();
  pets = facts(fact("pets", uuid(1), { name: "Rex" }));
  await page.user.click(
    block("Pets").getByRole("button", { name: "Try again" }),
  );
  await screen.findByRole("button", { name: "Rex" });
  await waitFor(() =>
    expect(document.activeElement)
      .toBe(screen.getByRole("heading", { name: "Pets" }))
  );
});

it("reads every page of a list, and shows no half of one", async () => {
  const first = (records: PersonRail["pets"]) =>
    records.status === "ready"
      ? { ...records, value: { ...records.value, nextCursor: "next" } }
      : records;
  const rail = {
    pets: first(facts(fact("pets", uuid(1), { name: "Rex" }))),
    work: first(
      facts(fact("work", uuid(2), { isCurrent: true, title: "Analyst" })),
    ),
  };
  await openPerson({
    answer: () => personReady({ rail }),
    routes: {
      [`GET ${PATH}/facts/pets`]: jsonResponse(
        facts(fact("pets", uuid(3), { name: "Tom" })).value,
      ),
      [`GET ${PATH}/facts/work`]: problemResponse(503),
    },
  });
  expect(block("Pets").getAllByRole("listitem")).toHaveLength(2);
  expect(screen.queryByText(/Analyst/u)).toBeNull();
  expect(block("Work").getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("shows the closest of a large family, then all of it", async () => {
  const relationships: PersonRail["relationships"] = {
    status: "ready",
    value: {
      list: {
        relationships: Array.from(
          { length: 10 },
          (_, index) => relative(uuid(index + 1), `Jane ${index}`, "friend"),
        ),
        status: "ready",
      },
      types: { options: [], selected: [], status: "ready" },
    },
  };
  const page = await openPerson({
    answer: () => personReady({ rail: { relationships } }),
  });
  const family = block("Family and friends");
  expect(family.getAllByRole("listitem")).toHaveLength(8);
  await page.user.click(family.getByRole("button", { name: "Show all 10" }));
  const all = family.getAllByRole("listitem");
  expect(all).toHaveLength(10);
  expect(all[8]?.contains(document.activeElement)).toBe(true);
});

it("names who introduced them, whom the person’s own answer only numbers", async () => {
  await openPerson({
    answer: () =>
      personReady({
        rail: {
          "first-meeting": facts(
            fact("first-meeting", uuid(1), { introducedByPersonId: uuid(2) }),
          ),
        },
      }),
    routes: {
      [`GET /api/v1/people/${uuid(2)}/identity`]: jsonResponse({
        person: {
          familyName: "Doe",
          givenName: "Jane",
          id: uuid(2),
          isDeceased: false,
          isPartial: false,
          updatedAt: revision,
        },
        status: "ready",
      }),
    },
  });
  expect(
    block("How you met").getByRole("link", { name: "Jane Doe" })
      .getAttribute("href"),
  ).toBe(`/app/people/${uuid(2)}`);
});
