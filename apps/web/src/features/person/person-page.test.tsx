// @vitest-environment happy-dom

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import { memberOf } from "../../lib/member.ts";
import { jsonResponse, problemResponse, stubApi } from "../../testing/api.ts";
import { ids, revision, workspaceSession } from "../../testing/fixtures.ts";
import { renderIsland } from "../../testing/render.tsx";
import {
  facts,
  openPerson,
  PATH,
  PERSON,
  personReady,
  TIMELINE,
} from "./person.test-helper.tsx";
import { PersonPage } from "./person-page.tsx";

const FOOD = `/api/v1/people/${ids.person}/facts/food-preferences`;
const FOOD_ID = "00000000-0000-4000-8000-000000000901";
const eats = (foodPreferences: string, updatedAt = revision) =>
  facts({
    id: FOOD_ID,
    section: "food-preferences",
    updatedAt,
    value: { foodPreferences, section: "food-preferences" },
  });

/** Opens the page of somebody the server answers `refusal` for. */
async function openWithout(refusal: Response) {
  const api = stubApi({ [PERSON]: refusal, [TIMELINE]: refusal });
  await renderIsland(
    <PersonPage member={memberOf(workspaceSession())} personId={ids.person} />,
  );
  return api;
}

describe("one person's page", () => {
  it("draws everything known from one read and their history", async () => {
    const page = await openPerson({
      answer: () =>
        personReady({
          person: { familyName: "Lovelace", nickname: "Countess" },
          rail: { "food-preferences": eats("No shellfish\nLikes figs") },
        }),
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent)
      .toContain("Ada Lovelace");
    const known = screen.getByRole("region", { name: "Good to know" });
    expect(within(known).getAllByRole("listitem")).toHaveLength(2);
    expect(document.title).toContain("Ada Lovelace");
    expect(page.api.calls().filter((call) => call.startsWith(PERSON)))
      .toHaveLength(2);
    await expectNoAxeViolations();
  });

  it("changes a detail in its dialog and shows what was saved", async () => {
    let food = "No shellfish";
    const page = await openPerson({
      answer: () => personReady({ rail: { "food-preferences": eats(food) } }),
      routes: {
        [`PUT ${FOOD}/${FOOD_ID}`]: ({ body }) => {
          food = (body as { foodPreferences: string }).foodPreferences;
          return jsonResponse({
            personUpdatedAt: revision,
            record: { id: FOOD_ID },
            status: "saved",
          });
        },
      },
    });
    const opener = screen.getByRole("button", { name: "No shellfish" });
    await page.user.click(opener);
    const field = await screen.findByRole("textbox");
    await page.user.clear(field);
    await page.user.type(field, "No nuts");
    await page.user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: "No nuts" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(page.sent(`PUT ${FOOD}/${FOOD_ID}`)).toEqual([
      expect.objectContaining({
        expectedPersonUpdatedAt: revision,
        expectedUpdatedAt: revision,
        foodPreferences: "No nuts",
      }),
    ]);
  });

  it("keeps what was typed when it changed elsewhere, and saves over it when asked again", async () => {
    const later = "2026-08-15T09:00:00.000000Z";
    let updatedAt = revision;
    const page = await openPerson({
      answer: () =>
        personReady({
          rail: { "food-preferences": eats("No shellfish", updatedAt) },
        }),
      routes: {
        [`PUT ${FOOD}/${FOOD_ID}`]: ({ body }) => {
          if (
            (body as { expectedUpdatedAt: string }).expectedUpdatedAt !== later
          ) {
            updatedAt = later;
            return problemResponse(409, { code: "profile_fact_stale" });
          }
          return jsonResponse({
            personUpdatedAt: later,
            record: { id: FOOD_ID },
            status: "saved",
          });
        },
      },
    });
    await page.user.click(screen.getByRole("button", { name: "No shellfish" }));
    const field = await screen.findByRole<HTMLTextAreaElement>("textbox");
    await page.user.type(field, ", no nuts");
    await page.user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("alert");
    expect(field.value).toBe("No shellfish, no nuts");
    await page.user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(page.sent(`PUT ${FOOD}/${FOOD_ID}`)).toHaveLength(2);
  });

  it("offers nothing to change on somebody archived but the way back", async () => {
    let archived = true;
    const page = await openPerson({
      answer: () =>
        personReady({
          archived,
          rail: { "food-preferences": eats("No shellfish") },
        }),
      routes: {
        [`POST /api/v1/people/${ids.person}/restore`]: () => {
          archived = false;
          return jsonResponse({
            person: { id: ids.person, updatedAt: revision },
            status: "restored",
          });
        },
      },
    });
    expect(screen.queryByRole("button", { name: "No shellfish" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Log contact" })).toBeNull();
    await page.user.click(screen.getByRole("button", { name: "Restore" }));
    await screen.findByRole("button", { name: "Log contact" });
  });

  it.each([
    [404, "Nobody here"],
    [403, "You can’t open this person"],
  ])("says so when the answer is %i, and leads on", async (status, name) => {
    await openWithout(problemResponse(status));
    await screen.findByRole("heading", { level: 1, name });
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("link", { name: "All people" })).toBeTruthy();
  });

  it("reads somebody again who did not load", async () => {
    const api = await openWithout(problemResponse(503));
    const again = await screen.findByRole("button", { name: "Try again" });
    api.route(PERSON, jsonResponse(personReady()));
    api.route(TIMELINE, jsonResponse({ items: [], status: "ready" }));
    api.route(
      `POST ${PATH}/view`,
      jsonResponse({ status: "recorded" }),
    );
    await userEvent.click(again);
    const name = await screen.findByRole("heading", { level: 1, name: "Ada" });
    await waitFor(() => expect(document.activeElement).toBe(name));
  });
});
