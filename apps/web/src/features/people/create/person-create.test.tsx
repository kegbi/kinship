// @vitest-environment happy-dom

import { act, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
import { ids, revision, workspaceSession } from "../../../testing/fixtures.ts";
import { adoptMount, drawShell, element } from "../../../testing/render.tsx";
import { mountPeopleCreate } from "./person-create.tsx";

const SESSION = "GET /api/v1/session";
const CREATE = "POST /api/v1/people";
const RHYTHM = "POST /api/v1/stay-in-touch-cadences";
const FACTS = "GET /api/v1/people/:personId/facts/contact-methods";
const CONTACT = "POST /api/v1/people/:personId/facts/contact-methods";
const PAGE = `/app/people/${ids.person}`;

const created = ({ body }: ApiRequest) =>
  jsonResponse({
    next: PAGE,
    person: { ...body as object, id: ids.person, updatedAt: revision },
    status: "created",
  }, 201);
const here = () => problemResponse(409, { code: "possible_duplicate" });

/** Opens the page at `address`, with `typed` in it before the island came. */
async function open(
  routes: ApiRoutes,
  { address = "/app/people/new", typed = {} }: {
    readonly address?: string;
    readonly typed?: Readonly<Record<string, string>>;
  } = {},
) {
  history.replaceState({}, "", address);
  drawShell(`<main><div data-people-create>
    <form id="people-create-form" method="post">
      ${
    ["givenName", "familyName", "nickname", "contact", "middleName"].map((
      name,
    ) => `<input name="${name}" value="${typed[name] ?? ""}">`).join("")
  }
      <input name="isPartial" type="checkbox">
    </form></div></main>`);
  const api = stubApi({
    [SESSION]: jsonResponse(workspaceSession()),
    ...routes,
  });
  const navigate = vi.fn();
  await act(async () => {
    adoptMount(mountPeopleCreate(document, navigate));
    await Promise.resolve();
  });
  const form = within(element("#people-create-form"));
  return {
    api,
    button: (name: string) => form.getByRole("button", { name }),
    field: (label: string) => form.getByLabelText<HTMLInputElement>(label),
    form,
    navigate,
    sent: (line: string) =>
      api.requests()
        .filter(({ method, url }) => `${method} ${url.pathname}` === line)
        .map(({ body }) => body as Record<string, unknown>),
    user: userEvent.setup(),
  };
}

describe("PEOPLE-001 adding a person", () => {
  it("saves them, their rhythm, and their phone number, and opens them", async () => {
    const page = await open({
      [CONTACT]: jsonResponse({}, 201),
      [CREATE]: created,
      [FACTS]: jsonResponse({
        options: [{ id: ids.member, kind: "contact-type", name: "Mobile" }],
        personUpdatedAt: revision,
        records: [],
        status: "ready",
      }),
      [RHYTHM]: jsonResponse({ status: "created" }, 201),
    });
    await page.user.type(page.field("First name"), "John");
    await page.user.type(page.field("Last name"), "Doe");
    await page.user.type(page.field("Phone or email"), "+1 555 0100");
    await page.user.click(page.button("Every 2 weeks"));
    await page.user.click(page.button("Add person"));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith(PAGE));
    expect(page.sent(CREATE)).toEqual([
      expect.objectContaining({ familyName: "Doe", givenName: "John" }),
    ]);
    expect(page.sent(RHYTHM)).toEqual([
      expect.objectContaining({
        intervalCount: 2,
        intervalUnit: "week",
        personId: ids.person,
      }),
    ]);
    expect(page.api.bodies()).toHaveLength(3);
  });

  it("starts with the names a link carries, unless others were typed", async () => {
    const page = await open({}, {
      address: "/app/people/new?givenName=John&familyName=Doe",
      typed: { givenName: "Jane" },
    });
    expect(page.field("First name").value).toBe("Jane");
    expect(page.field("Last name").value).toBe("Doe");
  });

  it("asks for a name before it sends anything", async () => {
    const page = await open({});
    await page.user.click(page.button("Add person"));
    expect(document.activeElement).toBe(page.field("First name"));
    expect(page.field("First name").getAttribute("aria-invalid")).toBe("true");
    expect(page.sent(CREATE)).toEqual([]);
  });

  it("does not take other words for a phone number or an email", async () => {
    const page = await open({}, {
      typed: { contact: "ask Jane", givenName: "John" },
    });
    await page.user.click(page.button("Add person"));
    expect(document.activeElement).toBe(page.field("Phone or email"));
    expect(page.sent(CREATE)).toEqual([]);
  });

  it("offers who is already here, or adds somebody else by that name", async () => {
    const known = (id: string, nickname?: string) => ({
      familyName: "Doe",
      givenName: "John",
      id,
      ...(nickname ? { nickname } : {}),
    });
    const page = await open({
      "GET /api/v1/people": jsonResponse({
        people: [known(ids.member, "Johnny"), known(ids.user)],
      }),
      [CREATE]: [here, created],
    }, { typed: { familyName: "doe", givenName: "john" } });
    await page.user.click(page.button("Add person"));
    const link = await page.form.findByRole("link", { name: "Open John Doe" });
    expect(link.getAttribute("href")).toBe(`/app/people/${ids.user}`);
    await expectNoAxeViolations();
    await page.user.click(page.button("Add anyway"));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith(PAGE));
    expect(page.sent(CREATE).map((body) => body.duplicateOverride)).toEqual([
      undefined,
      true,
    ]);
  });

  it("takes the question back once the name is changed", async () => {
    const page = await open({
      "GET /api/v1/people": jsonResponse({ people: [] }),
      [CREATE]: here,
    }, { typed: { givenName: "John" } });
    await page.user.click(page.button("Add person"));
    await page.form.findByRole("button", { name: "Add anyway" });
    await page.user.type(page.field("Last name"), "Doe");
    expect(page.button("Add person")).toBeTruthy();
    expect(page.form.queryByRole("button", { name: "Add anyway" })).toBeNull();
  });

  it("empties the form for another, and links to who was added", async () => {
    const page = await open({ [CREATE]: created }, {
      typed: { givenName: "John" },
    });
    await page.user.click(page.button("Add and start another"));
    const link = await page.form.findByRole("link", { name: "John" });
    expect(link.getAttribute("href")).toBe(PAGE);
    expect(page.field("First name").value).toBe("");
    expect(document.activeElement).toBe(page.field("First name"));
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it("sends the same person again when no answer came", async () => {
    const page = await open({ [CREATE]: [unreachable, created] }, {
      typed: { givenName: "John" },
    });
    await page.user.click(page.button("Add person"));
    await page.form.findByRole("alert");
    await page.user.click(page.button("Try again"));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith(PAGE));
    const [first, second] = page.sent(CREATE);
    expect(second).toEqual(first);
  });

  it("tries only the rhythm again when that is what failed", async () => {
    const page = await open({
      [CREATE]: created,
      [RHYTHM]: [
        problemResponse(409, { detail: "Not now." }),
        jsonResponse({ status: "created" }, 201),
      ],
    }, { typed: { givenName: "John" } });
    await page.user.click(page.button("Every week"));
    await page.user.click(page.button("Add person"));
    expect((await page.form.findByRole("alert")).textContent)
      .toContain("Not now.");
    expect(page.form.getByRole("link", { name: "Open John" })).toBeTruthy();
    await page.user.click(page.button("Try again"));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith(PAGE));
    expect(page.sent(CREATE)).toHaveLength(1);
    expect(page.sent(RHYTHM)).toHaveLength(2);
  });

  it("keeps an early press until it knows who is signed in", async () => {
    const session = deferred<Response>();
    const page = await open({ [CREATE]: created, [SESSION]: session.promise }, {
      typed: { givenName: "John" },
    });
    await page.user.click(page.button("Add person"));
    expect(page.sent(CREATE)).toEqual([]);
    session.resolve(jsonResponse(workspaceSession()));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith(PAGE));
  });
});
