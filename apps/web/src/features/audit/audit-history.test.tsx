// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  type StubbedApi,
} from "../../testing/api.ts";
import { ids, workspaceSession } from "../../testing/fixtures.ts";
import { renderIsland } from "../../testing/render.tsx";
import { AuditHistoryPage } from "./audit-history.tsx";
// Fetched on the first press; at hand here, however busy the machine is.
import "./about-menu.tsx";
import "./member-menu.tsx";

const SESSION = "GET /api/v1/session";
const EVENTS = "GET /api/v1/audit-events";
const PERSON_EVENTS = "GET /api/v1/people/:id/audit";
const MEMBERS = "GET /api/v1/workspace-members";
const OTHER = "00000000-0000-4000-8000-000000000021";
const JOHN = { id: "00000000-0000-4000-8000-000000000031", name: "John Doe" };
const JANE = { id: "00000000-0000-4000-8000-000000000032", name: "Jane Doe" };

const session = jsonResponse(workspaceSession());
const members = jsonResponse({
  invitations: [],
  members: [
    { email: "me@example.test", id: ids.member, name: "Joe", role: "owner" },
    {
      email: "mary@example.test",
      id: OTHER,
      name: "Mary Major",
      role: "admin",
    },
  ].map((member) => ({ ...member, status: "active" })),
  status: "ready",
});

let count = 0;
const event = (fields: Record<string, unknown> = {}) => ({
  action: "people.person-created",
  actor: { id: ids.member, name: `Workspace member ${ids.member}` },
  details: {},
  id: `00000000-0000-4000-8000-${String(++count).padStart(12, "0")}`,
  occurredAt: new Date().toISOString(),
  person: JOHN,
  redacted: false,
  subject: {},
  ...fields,
});
const page = (
  items: readonly object[],
  rest: Record<string, unknown> = {},
) => jsonResponse({ items, status: "ready", ...rest });

/** What the last search asked for, without the size of its page. */
const lastSearch = (api: StubbedApi) => {
  const search = api.requests()
    .filter(({ url }) => url.pathname.endsWith("/audit-events")).at(-1)!.url
    .searchParams;
  search.delete("limit");
  return Object.fromEntries(search);
};

describe("the history of a workspace", () => {
  it("tells who did what to whom under its day, and leads to them", async () => {
    const api = stubApi({
      [EVENTS]: page([
        event({
          action: "relationships.relationship-changed",
          details: {
            action: "create",
            fromPersonId: JOHN.id,
            toPersonId: JANE.id,
          },
          people: [JOHN, JANE],
          relationshipType: "Partner",
        }),
        event({ occurredAt: "2025-01-05T12:00:00.000Z" }),
      ]),
      [SESSION]: session,
    });
    await renderIsland(<AuditHistoryPage />);
    const today = (await screen.findByRole("heading", { name: /^Today/ }))
      .parentElement!;
    expect(within(today).getByRole("listitem").textContent)
      .toContain("You added Jane Doe as John Doe’s partner");
    expect(
      within(today).getByRole("link", { name: "Jane Doe" })
        .getAttribute("href"),
    ).toBe(`/app/people/${JANE.id}`);
    expect(screen.getByRole("heading", { name: /2025/ })).toBeTruthy();
    // Nobody's name is missing, so the members are not read.
    expect(api.calls().filter((call) => call.includes("members"))).toEqual([]);
    await expectNoAxeViolations();
  });

  it("looks up the name of another member", async () => {
    stubApi({
      [EVENTS]: page([
        event({ actor: { id: OTHER, name: `Workspace member ${OTHER}` } }),
      ]),
      [MEMBERS]: members,
      [SESSION]: session,
    });
    await renderIsland(<AuditHistoryPage />);
    await waitFor(() =>
      expect(screen.getByRole("listitem").textContent)
        .toContain("Mary Major added John Doe")
    );
  });

  it("narrows to a person, a member, a kind, and a time, and clears", async () => {
    const user = userEvent.setup();
    const api = stubApi({
      [EVENTS]: () => page([event()]),
      [MEMBERS]: members,
      "GET /api/v1/people": jsonResponse({
        people: [{ familyName: "Doe", givenName: "John", id: JOHN.id }],
        status: "ready",
      }),
      [SESSION]: session,
    });
    await renderIsland(<AuditHistoryPage />);

    await user.click(
      await screen.findByRole("combobox", { name: "About: anyone" }),
    );
    await user.click(await screen.findByRole("option", { name: "John Doe" }));
    await waitFor(() => expect(lastSearch(api)).toEqual({ personId: JOHN.id }));

    await user.click(screen.getByRole("button", { name: "Done by: anyone" }));
    await user.click(
      await screen.findByRole("menuitemradio", { name: "Mary Major" }),
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "What" }),
      "Tasks",
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "When" }),
      "Today",
    );
    await waitFor(() =>
      expect(lastSearch(api)).toEqual({
        action: "planning.task-created-or-state-changed",
        actorMemberId: OTHER,
        from: expect.any(String),
        personId: JOHN.id,
      })
    );

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(lastSearch(api)).toEqual({}));
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("adds what happened earlier, and starts again when the list moved", async () => {
    const user = userEvent.setup();
    const api = stubApi({
      [EVENTS]: [
        page([event()], { nextCursor: "second" }),
        page([event({ person: JANE })], { nextCursor: "third" }),
        problemResponse(409, { code: "audit_cursor_stale" }),
        page([event({ person: JANE })]),
      ],
      [SESSION]: session,
    });
    await renderIsland(<AuditHistoryPage />);
    const earlier = { name: "Show earlier" };
    await user.click(await screen.findByRole("button", earlier));
    await waitFor(() =>
      expect(screen.getAllByRole("listitem")).toHaveLength(2)
    );
    expect(lastSearch(api)).toEqual({ cursor: "second" });

    await user.click(screen.getByRole("button", earlier));
    await waitFor(() =>
      expect(screen.getAllByRole("listitem")).toHaveLength(1)
    );
    expect(lastSearch(api)).toEqual({});
    expect(screen.queryByRole("button", earlier)).toBeNull();
  });

  it("keeps what is there when earlier events do not load", async () => {
    const user = userEvent.setup();
    stubApi({
      [EVENTS]: [
        page([event()], { nextCursor: "second" }),
        problemResponse(500),
        page([event()]),
      ],
      [SESSION]: session,
    });
    await renderIsland(<AuditHistoryPage />);
    const earlier = await screen.findByRole("button", { name: "Show earlier" });
    await user.click(earlier);
    await screen.findByRole("alert");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    await user.click(earlier);
    await waitFor(() =>
      expect(screen.getAllByRole("listitem")).toHaveLength(2)
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why there is nothing, and tries again", async () => {
    const user = userEvent.setup();
    stubApi({
      [EVENTS]: [problemResponse(403), page([])],
      [SESSION]: session,
    });
    await renderIsland(<AuditHistoryPage />);
    expect((await screen.findByRole("alert")).textContent)
      .toMatch(/owner or an admin/);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Nothing has happened here yet.");
  });
});

describe("the history of one person", () => {
  it("leads back to them, and links only the others", async () => {
    const user = userEvent.setup();
    stubApi({
      [PERSON_EVENTS]: page([
        event({
          action: "interactions.interaction-changed",
          details: {
            action: "update",
            fields: ["description"],
            kind: "activity",
            participantIds: [JOHN.id, JANE.id],
          },
          people: [JOHN, JANE],
        }),
      ], { person: JOHN, status: "archived" }),
      [SESSION]: session,
    });
    await renderIsland(<AuditHistoryPage personId={JOHN.id} />);
    await screen.findByRole("link", { name: "John Doe" });
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual([`/app/people/${JOHN.id}`, `/app/people/${JANE.id}`]);
    expect(screen.getByText("Archived")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /^About/ })).toBeNull();
    await user.click(screen.getByText("What changed"));
    expect(screen.getByText("Changed: the text")).toBeTruthy();
    await expectNoAxeViolations();
  });
});
