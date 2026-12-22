// @vitest-environment happy-dom

import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  afterRequests,
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { PeopleDuplicates } from "./people-duplicates.tsx";

const SESSION = "GET /api/v1/session";
const DUPLICATES = "GET /api/v1/people/duplicates";
const DISMISS = "POST /api/v1/people/duplicates/dismissals";
const PREVIEW = "GET /api/v1/people/:primaryId/merge-preview";
const MERGE = "POST /api/v1/people/:primaryId/merge";

const id = (last: number) =>
  `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;
const john = { familyName: "Doe", givenName: "John", id: id(1) };
const johnny = { ...john, id: id(2), nickname: "Johnny" };
const jane = { familyName: "Doe", givenName: "Jane", id: id(3) };
const mary = { familyName: "Major", givenName: "Mary", id: id(4) };
const johns = { people: [john, johnny], reasons: ["email", "name"] };
const others = { people: [jane, mary], reasons: ["phone"] };
const twice = (pairs: readonly unknown[], truncated = false) =>
  jsonResponse({ pairs, status: "ready", truncated });
const session = { [SESSION]: jsonResponse(workspaceSession()) };
const dismissed = jsonResponse({
  personIds: [john.id, johnny.id],
  status: "dismissed",
});

/** The line and its dialog, as they stand on the People page. */
async function review(routes: ApiRoutes) {
  const api = stubApi({ ...session, ...routes });
  const navigate = vi.fn();
  await renderIsland(<PeopleDuplicates navigate={navigate} />);
  const user = userEvent.setup();
  const opener = await screen.findByRole("button", { name: "Take a look" });
  await user.click(opener);
  const dialog = within(await screen.findByRole("dialog"));
  return { api, dialog, navigate, opener, user };
}

describe("PEOPLE-008 possible duplicates", () => {
  it("draws nothing when nobody is in here twice, or when that is not known", async () => {
    for (const answer of [twice([]), problemResponse(503)]) {
      const api = stubApi({ ...session, [DUPLICATES]: answer });
      const { island } = await renderIsland(<PeopleDuplicates />);
      await afterRequests(api, DUPLICATES, 1);
      expect(island.textContent).toBe("");
      cleanup();
    }
  });

  it("shows both people of each pair and what they share", async () => {
    const { dialog } = await review({ [DUPLICATES]: twice([johns, others]) });
    const [first, second] = dialog.getAllByRole("listitem");
    expect(
      within(first!).getAllByRole("link").map((link) =>
        link.getAttribute("href")
      ),
    ).toEqual([`/app/people/${john.id}`, `/app/people/${johnny.id}`]);
    expect(first!.textContent).toContain("Same name and email address");
    expect(second!.textContent).toContain("Same phone number");
    await expectNoAxeViolations();
  });

  it("merges a pair and opens whoever stayed; called off, it returns to the pair", async () => {
    const identity = (person: typeof john) => ({
      ...person,
      isDeceased: false,
      isPartial: false,
      lifecycle: "active",
      updatedAt: "2026-12-01T10:00:00.000000Z",
    });
    const { api, dialog, navigate, user } = await review({
      [DUPLICATES]: twice([johns]),
      [MERGE]: jsonResponse({
        duplicateId: johnny.id,
        moved: 4,
        next: `/app/people/${john.id}`,
        person: identity(john),
        status: "merged",
      }),
      [PREVIEW]: jsonResponse({
        conflicts: [],
        conflictsDigest: "ab".repeat(32),
        duplicate: identity(johnny),
        moves: 4,
        primary: identity(john),
        status: "ready",
      }),
    });
    const merge = dialog.getByRole("button", { name: /^Merge John Doe/ });
    const opened = async () =>
      within(await screen.findByRole("dialog", { name: "Merge two people" }));
    await user.click(merge);
    await user.click(
      (await opened()).getByRole("button", { name: "Cancel" }),
    );
    await waitFor(() => expect(document.activeElement).toBe(merge));

    await user.click(merge);
    const again = await opened();
    // Whoever was added first stays, unless the member says otherwise.
    expect(again.getByRole("radio", { name: /added first/ }))
      .toHaveProperty("checked", true);
    const confirm = again.getByRole<HTMLButtonElement>("button", {
      name: "Merge",
    });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    await user.click(confirm);
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(`/app/people/${john.id}`)
    );
    expect(api.requests().at(-1)?.params).toEqual({ primaryId: john.id });
  });

  it("keeps two people apart and moves on, until nobody is left and the line goes", async () => {
    const { api, dialog, user } = await review({
      [DISMISS]: dismissed,
      [DUPLICATES]: twice([johns, others]),
    });
    await user.click(
      dialog.getByRole("button", { name: /^They’re different: John Doe/ }),
    );
    const next = await dialog.findByRole("button", {
      name: "Merge Jane Doe and Mary Major",
    });
    await waitFor(() => expect(document.activeElement).toBe(next));
    expect(dialog.getAllByRole("listitem")).toHaveLength(1);
    await user.click(
      dialog.getByRole("button", { name: /^They’re different: Jane Doe/ }),
    );
    const done = await dialog.findByRole("button", { name: "Done" });
    await waitFor(() => expect(document.activeElement).toBe(done));
    await user.click(done);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Take a look" })).toBeNull();
    expect(api.bodies().filter(Boolean)).toEqual([
      { personIds: [john.id, johnny.id] },
      { personIds: [jane.id, mary.id] },
    ]);
  });

  it("keeps the pair and says so when that was not saved", async () => {
    const { dialog, user } = await review({
      [DISMISS]: [
        problemResponse(403, { detail: "You can’t change this." }),
        unreachable,
        dismissed,
      ],
      [DUPLICATES]: twice([johns]),
    });
    const different = dialog.getByRole("button", {
      name: /^They’re different/,
    });
    await user.click(different);
    expect((await dialog.findByRole("alert")).textContent)
      .toBe("You can’t change this.");
    await user.click(different);
    await waitFor(() =>
      expect(dialog.getByRole("alert").textContent).toMatch(/try again/)
    );
    await user.click(different);
    expect(await dialog.findByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("REL-090 asks for the next ones once the last of a long list is answered, and again if they did not load", async () => {
    const { dialog, user } = await review({
      [DISMISS]: dismissed,
      [DUPLICATES]: [twice([johns], true), unreachable, twice([others])],
    });
    await user.click(
      dialog.getByRole("button", { name: /^They’re different/ }),
    );
    await user.click(await dialog.findByRole("button", { name: "Try again" }));
    expect(
      await dialog.findByRole("button", {
        name: "Merge Jane Doe and Mary Major",
      }),
    ).toBeTruthy();
  });
});
