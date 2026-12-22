// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ManagedMember,
  WorkspaceMembers,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiRoutes,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { ids, workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { Members } from "./members.tsx";
// Fetched on the first press; at hand here, however busy the machine is.
import "../../../components/ui/action-menu.tsx";
import "./invite-dialog.tsx";
import "./member-question.tsx";

const MEMBERS = "/api/v1/settings/members";
const INVITATIONS = "/api/v1/workspace-invitations";
const DAY = 86_400_000;

const you: ManagedMember = {
  email: "john@example.test",
  id: ids.member,
  name: "John Doe",
  role: "owner",
  status: "active",
};
const jane: ManagedMember = {
  email: "jane@example.test",
  id: "jane",
  name: "Jane Doe",
  role: "member",
  status: "active",
};
const invitation: WorkspaceMembers["invitations"][number] = {
  createdAt: new Date(Date.now() - DAY).toISOString(),
  email: "joe@example.test",
  expiresAt: new Date(Date.now() + 6 * DAY).toISOString(),
  id: "joe",
  invitedBy: { id: ids.member, name: "John Doe" },
  role: "member",
  status: "pending",
};

const user = userEvent.setup();
const navigate = vi.fn();

/** Opens the page; the server keeps who is in the workspace, and invited. */
async function open(
  first: readonly ManagedMember[],
  invited: readonly (typeof invitation)[] = [],
  routes: ApiRoutes = {},
) {
  let members = first;
  let invitations = invited;
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    [`GET ${MEMBERS}`]: () => jsonResponse({ members, status: "ready" }),
    "GET /api/v1/workspace-members": () =>
      jsonResponse({ invitations, members: [], status: "ready" }),
    [`PATCH ${MEMBERS}/:id`]: ({ body, params }) => {
      members = members.map((each) =>
        each.id === params.id ? { ...each, ...body as object } : each
      );
      return jsonResponse({ member: members[0], status: "ready" });
    },
    [`POST ${INVITATIONS}`]: ({ body }) => {
      const made = { ...invitation, id: "new", ...body as object };
      // A new link for the same address takes the place of the old one.
      invitations = [
        ...invitations.filter(({ email }) => email !== made.email),
        made,
      ];
      return jsonResponse({ invitation: made, status: "sent" }, 201);
    },
    [`DELETE ${INVITATIONS}/:id`]: ({ params }) => {
      invitations = invitations.filter(({ id }) => id !== params.id);
      return jsonResponse({ status: "revoked" });
    },
    ...routes,
  });
  await renderIsland(<Members navigate={navigate} />);
  await screen.findByRole("list", { name: "Members" });
  return api;
}
const row = (name: string) =>
  screen.getAllByRole("listitem").find((each) =>
    each.textContent!.includes(name)
  )!;
async function choose(name: string, item: string): Promise<void> {
  await user.click(screen.getByRole("button", { name: `More for ${name}` }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}
/** Answers the question that is open. */
async function answer(name: string): Promise<void> {
  const dialog = within(await screen.findByRole("alertdialog"));
  await user.click(dialog.getByRole("button", { name }));
}

afterEach(() => void navigate.mockClear());

describe("members", () => {
  it("changes what someone may do, and keeps their place", async () => {
    const api = await open([you, jane]);
    expect(row("John Doe").textContent).toContain("You");
    await expectNoAxeViolations();
    await choose("Jane Doe", "Make them an admin");
    await waitFor(() => expect(row("Jane Doe").textContent).toContain("Admin"));
    expect(api.bodies()).toEqual([{ role: "admin", status: "active" }]);
    expect(document.activeElement)
      .toBe(screen.getByRole("button", { name: "More for Jane Doe" }));
  });

  it("does not let someone back in whom another owner suspended meanwhile", async () => {
    const api = await open([you, jane]);
    api.route(
      `GET ${MEMBERS}`,
      jsonResponse({
        members: [you, { ...jane, status: "suspended" }],
        status: "ready",
      }),
    );
    await choose("Jane Doe", "Make them an admin");
    await screen.findByRole("alert");
    await waitFor(() =>
      expect(row("Jane Doe").textContent).toContain("Suspended")
    );
    expect(api.bodies()).toEqual([]);
  });

  it("makes someone an owner only once that is confirmed", async () => {
    const api = await open([you, jane]);
    await choose("Jane Doe", "Make them an owner");
    expect(api.bodies()).toEqual([]);
    await answer("Make them an owner");
    await waitFor(() => expect(row("Jane Doe").textContent).toContain("Owner"));
  });

  it("looks again when nobody knows whether they are an owner now", async () => {
    let made = false;
    const { route } = await open([you, jane]);
    route(`GET ${MEMBERS}`, () =>
      jsonResponse({
        members: [you, made ? { ...jane, role: "owner" } : jane],
        status: "ready",
      }));
    route(`PATCH ${MEMBERS}/:id`, () => {
      made = true;
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    await choose("Jane Doe", "Make them an owner");
    await answer("Make them an owner");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByRole("alert").textContent).toContain("may have");
    await waitFor(() => expect(row("Jane Doe").textContent).toContain("Owner"));
    // What was said about that is not said about the next question.
    await choose("Jane Doe", "Suspend");
    const next = within(await screen.findByRole("alertdialog"));
    expect(next.queryByRole("alert")).toBeNull();
  });

  it("suspends someone only once that is confirmed, and lets them back in", async () => {
    const api = await open([you, jane]);
    await choose("Jane Doe", "Suspend");
    expect(api.bodies()).toEqual([]);
    await answer("Suspend");
    await waitFor(() =>
      expect(row("Jane Doe").textContent).toContain("Suspended")
    );
    await choose("Jane Doe", "Let them back in");
    await waitFor(() =>
      expect(row("Jane Doe").textContent).not.toContain("Suspended")
    );
    expect(api.bodies()).toEqual([
      { role: "member", status: "suspended" },
      { role: "member", status: "active" },
    ]);
  });

  it.each([
    ["opens what is left to them", {}, "/app/settings"],
    [
      "shows how things stand when the answer was lost",
      { [`PATCH ${MEMBERS}/:id`]: unreachable },
      "/app/settings/members",
    ],
  ])(
    "asks before someone gives up their own role, then %s",
    async (_, routes, page) => {
      await open([you, { ...jane, role: "owner" }], [], routes);
      await choose("John Doe", "Make yourself a member");
      await answer("Become a member");
      await waitFor(() => expect(navigate).toHaveBeenCalledWith(page));
    },
  );

  it("says why a change was refused", async () => {
    await open([you, jane], [], {
      [`PATCH ${MEMBERS}/:id`]: problemResponse(409, { detail: "Not now." }),
    });
    await choose("Jane Doe", "Make them an admin");
    expect((await screen.findByRole("alert")).textContent).toBe("Not now.");
    expect(row("Jane Doe").textContent).toContain("Member");
  });

  it("invites someone, and keeps the address when that is refused", async () => {
    const api = await open([you]);
    api.route(`POST ${INVITATIONS}`, [
      problemResponse(409, { code: "already_member" }),
      jsonResponse({ invitation, status: "sent" }, 201),
    ]);
    await user.click(screen.getByRole("button", { name: "Invite someone" }));
    const dialog = within(await screen.findByRole("dialog"));
    const email = dialog.getByLabelText<HTMLInputElement>("Email");
    await user.type(email, "Joe{Enter}");
    await dialog.findByRole("alert");
    expect(api.bodies()).toEqual([]);
    await user.type(email, "@Example.test");
    await user.click(dialog.getByRole("radio", { name: "Admin" }));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(api.bodies()).toHaveLength(1));
    await dialog.findByRole("alert");
    expect(email.value).toBe("Joe@Example.test");
    await user.click(dialog.getByRole("button", { name: "Send invitation" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement)
        .toBe(screen.getByRole("button", { name: "Invite someone" }))
    );
    expect(api.bodies().at(-1)).toEqual({
      email: "joe@example.test",
      role: "admin",
    });
  });

  it("lists an invitation that may have gone out", async () => {
    const { route } = await open([you], [invitation]);
    route(`POST ${INVITATIONS}`, unreachable);
    route(
      "GET /api/v1/workspace-members",
      jsonResponse({
        invitations: [invitation, {
          ...invitation,
          email: "kim@example.test",
          id: "kim",
        }],
        members: [],
        status: "ready",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Invite someone" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Email"), "kim@example.test{Enter}");
    await dialog.findByRole("alert");
    expect(await screen.findByText("kim@example.test")).toBeTruthy();
  });

  it("sends an invited person a new link, or takes the invitation back", async () => {
    const api = await open([you], [invitation]);
    await choose("joe@example.test", "Send a new link");
    await waitFor(() =>
      expect(api.bodies()).toEqual([{
        email: "joe@example.test",
        role: "member",
      }])
    );
    // The new invitation has a row of its own; the focus is on it.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "More for joe@example.test" }),
      )
    );
    api.route(`DELETE ${INVITATIONS}/:id`, problemResponse(503));
    await choose("joe@example.test", "Take the invitation back");
    await answer("Take it back");
    await within(screen.getByRole("alertdialog")).findByRole("alert");
  });

  it("leaves the focus with whoever went on to write an address", async () => {
    const { route } = await open([you], [invitation]);
    const held = deferred<Response>();
    route("GET /api/v1/workspace-members", held.promise);
    await choose("joe@example.test", "Send a new link");
    await user.click(screen.getByRole("button", { name: "Invite someone" }));
    const email = within(await screen.findByRole("dialog"))
      .getByLabelText<HTMLInputElement>("Email");
    await user.type(email, "jane@");
    held.resolve(jsonResponse({
      invitations: [{
        ...invitation,
        id: "new",
        invitedBy: { id: jane.id, name: jane.name },
      }],
      members: [],
      status: "ready",
    }));
    await screen.findByText(/by Jane Doe/);
    await user.keyboard("example.test");
    expect(email.value).toBe("jane@example.test");
  });

  it("leaves the focus in a question that was opened meanwhile", async () => {
    const kim = { ...invitation, email: "kim@example.test", id: "kim" };
    const { route } = await open([you], [invitation, kim]);
    const held = deferred<Response>();
    route("GET /api/v1/workspace-members", held.promise);
    await choose("joe@example.test", "Send a new link");
    await choose("kim@example.test", "Take the invitation back");
    const question = await screen.findByRole("alertdialog");
    held.resolve(jsonResponse({
      invitations: [{
        ...invitation,
        id: "new",
        invitedBy: { id: jane.id, name: jane.name },
      }, kim],
      members: [],
      status: "ready",
    }));
    await screen.findByText(/by Jane Doe/);
    expect(question.contains(document.activeElement)).toBe(true);
  });

  it("goes back to inviting once the last invitation is gone", async () => {
    await open([you], [invitation]);
    await choose("joe@example.test", "Take the invitation back");
    await answer("Take it back");
    await waitFor(() =>
      expect(screen.queryByRole("list", { name: "Invited" })).toBeNull()
    );
    await waitFor(() =>
      expect(document.activeElement)
        .toBe(screen.getByRole("button", { name: "Invite someone" }))
    );
  });

  it("reads the members again when they did not load", async () => {
    stubApi({
      "GET /api/v1/session": jsonResponse(workspaceSession()),
      [`GET ${MEMBERS}`]: [
        unreachable,
        jsonResponse({ members: [you], status: "ready" }),
      ],
      "GET /api/v1/workspace-members": jsonResponse({
        invitations: [],
        members: [],
        status: "ready",
      }),
    });
    await renderIsland(<Members navigate={navigate} />);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("list", { name: "Members" });
  });
});
