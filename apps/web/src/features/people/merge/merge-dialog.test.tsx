// @vitest-environment happy-dom

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiRequest,
  type ApiRoutes,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { ids } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { MergeDialog } from "./merge-dialog.tsx";
import type { MergePerson } from "./merge-state.ts";

const PEOPLE = "GET /api/v1/people";
const PREVIEW = "GET /api/v1/people/:primaryId/merge-preview";
const MERGE = "POST /api/v1/people/:primaryId/merge";

const john: MergePerson = {
  familyName: "Doe",
  givenName: "John",
  id: ids.person,
  nickname: "Johnny",
};
const twin: MergePerson = {
  familyName: "Doe",
  givenName: "John",
  id: "00000000-0000-4000-8000-000000000201",
};
const birthday = {
  discarded: "12 March",
  fact: "birthday",
  kept: "10 December",
};

/** One revision per person, so a request shows whose it carries. */
const revisionOf = (id: string, second = 0) =>
  `2026-12-01T10:0${second}:${id.slice(-2)}.000000Z`;
const identity = (id: string, second: number) => ({
  givenName: "John",
  id,
  isDeceased: false,
  isPartial: false,
  lifecycle: "active",
  updatedAt: revisionOf(id, second),
});
/** What the server says the merge that was asked about would do. */
const preview = (
  { conflicts = [], digest = "ab", second = 0 }: {
    readonly conflicts?: readonly unknown[];
    readonly digest?: string;
    readonly second?: number;
  } = {},
) =>
({ params, url }: ApiRequest) =>
  jsonResponse({
    conflicts,
    conflictsDigest: digest.repeat(32),
    duplicate: identity(url.searchParams.get("duplicateId")!, second),
    moves: 12,
    primary: identity(params.primaryId!, second),
    status: "ready",
  });
const merged = jsonResponse({
  duplicateId: twin.id,
  moved: 12,
  next: `/app/people/${ids.person}`,
  person: identity(ids.person, 5),
  status: "merged",
});
const people = (...found: readonly MergePerson[]) =>
  jsonResponse({
    lifecycle: "active",
    people: found.map((person) => ({
      ...person,
      isPartial: false,
      isStarred: false,
      lifecycle: "active",
      tagCount: 0,
      tags: [],
    })),
    status: "ready",
  });

async function open(routes: ApiRoutes, other?: MergePerson) {
  const api = stubApi(routes);
  const onCancel = vi.fn();
  const onMerged = vi.fn();
  await renderIsland(
    <MergeDialog
      anchor={john}
      finalFocus={createRef()}
      nameOrder="given_family_nickname"
      onCancel={onCancel}
      onMerged={onMerged}
      other={other}
      roles={{ anchor: "this person", other: "chosen person" }}
      workspaceId={ids.workspace}
    />,
  );
  const dialog = within(await screen.findByRole("dialog"));
  const mergeButton = () =>
    dialog.getByRole<HTMLButtonElement>("button", { name: "Merge" });
  return {
    api,
    dialog,
    mergeButton,
    onCancel,
    onMerged,
    sent: () => api.requests().filter(({ method }) => method === "POST"),
    user: userEvent.setup(),
  };
}

describe("PEOPLE-008 merging two people", () => {
  it("offers whoever shares the first name, finds others as the name is typed, and lets the member choose again", async () => {
    const { api, dialog, user } = await open({
      [PEOPLE]: people(twin),
      [PREVIEW]: preview(),
    });
    const search = dialog.getByRole<HTMLInputElement>("searchbox", {
      name: /^Who else is John Doe/,
    });
    await waitFor(() => expect(document.activeElement).toBe(search));
    await dialog.findByRole("button", { name: "John Doe" });
    await user.clear(search);
    await user.type(search, "Joe");
    const searched = () =>
      api.requests().map(({ url }) => Object.fromEntries(url.searchParams));
    await waitFor(() =>
      expect(searched().at(-1)).toEqual(
        { excludePersonId: ids.person, limit: "10", search: "Joe" },
      )
    );
    expect(searched()[0]).toEqual(
      { excludePersonId: ids.person, limit: "10", search: "John" },
    );
    await expectNoAxeViolations();

    await user.click(await dialog.findByRole("button", { name: "John Doe" }));
    const stays = dialog.getByRole("radio", { name: /this person/ });
    expect(stays).toHaveProperty("checked", true);
    expect(document.activeElement).toBe(stays);
    await user.click(
      dialog.getByRole("button", { name: "Choose someone else" }),
    );
    expect(document.activeElement).toBe(dialog.getByRole("searchbox"));
  });

  it("says when nobody else has the name, and looks again when people did not load", async () => {
    const { dialog, user } = await open({
      [PEOPLE]: [unreachable, people()],
    });
    await user.click(await dialog.findByRole("button", { name: "Try again" }));
    expect((await dialog.findByText(/^Nobody else/)).role).toBe("status");
  });

  it("shows where the two differ and merges into whoever is chosen to stay, against what was shown", async () => {
    const { api, dialog, mergeButton, onMerged, sent, user } = await open({
      [MERGE]: merged,
      [PREVIEW]: preview({ conflicts: [birthday] }),
    }, twin);
    expect(dialog.queryByRole("button", { name: "Choose someone else" }))
      .toBeNull();
    const row = await dialog.findByRole("listitem");
    expect(row.textContent).toMatch(/Birthday.*10 December.*12 March/);
    await expectNoAxeViolations();

    await user.click(dialog.getByRole("radio", { name: /chosen person/ }));
    await waitFor(() => expect(mergeButton().disabled).toBe(false));
    await user.click(mergeButton());
    await waitFor(() => expect(onMerged).toHaveBeenCalledTimes(1));
    expect(
      api.requests().filter(({ method }) => method === "GET")
        .map(({ params }) => params.primaryId),
    ).toEqual([john.id, twin.id]);
    expect(sent().map(({ body, params }) => ({ body, params }))).toEqual([{
      body: {
        confirmed: true,
        conflictsDigest: "ab".repeat(32),
        duplicateId: john.id,
        duplicateRevision: revisionOf(john.id),
        primaryRevision: revisionOf(twin.id),
      },
      params: { primaryId: twin.id },
    }]);
  });

  it("ignores an answer about the choice before", async () => {
    const late = deferred<Response>();
    const { dialog, mergeButton, sent, user } = await open({
      [PREVIEW]: [late.promise, () => new Promise<Response>(() => undefined)],
    }, twin);
    await user.click(dialog.getByRole("radio", { name: /chosen person/ }));
    await act(async () => {
      late.resolve(jsonResponse({
        conflicts: [birthday],
        conflictsDigest: "ab".repeat(32),
        duplicate: identity(twin.id, 0),
        moves: 1,
        primary: identity(john.id, 0),
        status: "ready",
      }));
      await late.promise;
    });
    expect(dialog.queryByRole("listitem")).toBeNull();
    expect(mergeButton().disabled).toBe(true);
    await user.click(mergeButton());
    expect(sent()).toEqual([]);
  });

  it("merges nothing when one of them changed, shows how they are now, and confirms against that", async () => {
    const { dialog, mergeButton, onMerged, sent, user } = await open({
      [MERGE]: [
        problemResponse(409, { code: "merge_conflicts_changed" }),
        merged,
      ],
      [PREVIEW]: [
        preview(),
        preview({ conflicts: [birthday], digest: "cd", second: 7 }),
      ],
    }, twin);
    await waitFor(() => expect(mergeButton().disabled).toBe(false));
    await user.click(mergeButton());
    expect(await dialog.findByRole("alert")).toBeTruthy();
    expect((await dialog.findByRole("listitem")).textContent)
      .toContain("Birthday");
    expect(onMerged).not.toHaveBeenCalled();
    await user.click(mergeButton());
    await waitFor(() => expect(onMerged).toHaveBeenCalledTimes(1));
    expect(sent()[1]?.body).toMatchObject({
      conflictsDigest: "cd".repeat(32),
      duplicateRevision: revisionOf(twin.id, 7),
      primaryRevision: revisionOf(john.id, 7),
    });
  });

  it("says why two people cannot be merged", async () => {
    const { dialog, mergeButton } = await open({
      [PREVIEW]: problemResponse(409, { code: "merge_both_members" }),
    }, twin);
    expect(await dialog.findByRole("alert")).toBeTruthy();
    expect(dialog.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(mergeButton().disabled).toBe(true);
  });

  it("reads again what a merge would change when that did not load", async () => {
    const { dialog, mergeButton, user } = await open({
      [PREVIEW]: [problemResponse(503), preview()],
    }, twin);
    await user.click(await dialog.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mergeButton().disabled).toBe(false));
  });

  it("closes on Escape and Cancel, but not while it is merging", async () => {
    const answer = deferred<Response>();
    const { dialog, mergeButton, onCancel, user } = await open({
      [MERGE]: answer.promise,
      [PREVIEW]: preview(),
    }, twin);
    await waitFor(() => expect(mergeButton().disabled).toBe(false));
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.click(mergeButton());
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("button", { name: "Close" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await act(async () => {
      answer.resolve(problemResponse(409, { detail: "They are archived." }));
      await answer.promise;
    });
    expect((await dialog.findByRole("alert")).textContent)
      .toBe("They are archived.");
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
