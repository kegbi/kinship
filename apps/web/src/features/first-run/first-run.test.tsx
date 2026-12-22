// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { memberOf } from "../../lib/member.ts";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  type ApiRequest,
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../testing/api.ts";
import { ids, revision, workspaceSession } from "../../testing/fixtures.ts";
import { renderIsland } from "../../testing/render.tsx";
import { FirstRun } from "./first-run.tsx";

const CREATE = "POST /api/v1/people";
const RHYTHM = "POST /api/v1/stay-in-touch-cadences";

const created = ({ body }: ApiRequest) =>
  jsonResponse({
    next: `/app/people/${ids.person}`,
    person: { ...body as object, id: ids.person, updatedAt: revision },
    status: "created",
  }, 201);
const kept = () => jsonResponse({ status: "created" }, 201);

async function open(
  routes: ApiRoutes = {},
  role: "member" | "owner" = "owner",
) {
  const api = stubApi(routes);
  const onAdded = vi.fn();
  const member = memberOf(
    workspaceSession({ member: { id: ids.member, role } }),
  );
  await renderIsland(<FirstRun member={member} onAdded={onAdded} />);
  const user = userEvent.setup();
  return {
    add: () => user.click(screen.getByRole("button")),
    name: (number: number) =>
      screen.getByLabelText<HTMLInputElement>(`Name ${number}`),
    onAdded,
    sent: (line: string) =>
      api.requests()
        .filter(({ method, url }) => `${method} ${url.pathname}` === line)
        .map(({ body }) => body as Record<string, unknown>),
    user,
  };
}

describe("the first names in an empty workspace", () => {
  it("adds each person with their rhythm, and then says so", async () => {
    const page = await open({ [CREATE]: created, [RHYTHM]: kept });
    await page.user.type(page.name(1), "Nana");
    await page.user.selectOptions(
      screen.getByLabelText("How often, Nana"),
      "Every week",
    );
    await page.user.type(page.name(2), "John Doe");
    expect(screen.getByRole("button").textContent).toBe("Add 2 people");
    await page.add();
    await waitFor(() => expect(page.onAdded).toHaveBeenCalledOnce());
    expect(page.sent(CREATE)).toEqual([
      expect.objectContaining({ givenName: "Nana" }),
      expect.objectContaining({ familyName: "Doe", givenName: "John" }),
    ]);
    expect(page.sent(RHYTHM)).toEqual([
      expect.objectContaining({ intervalCount: 1, intervalUnit: "week" }),
    ]);
  });

  it("always has room for one more name", async () => {
    const page = await open();
    for (const number of [1, 2, 3, 4]) {
      await page.user.type(page.name(number), "Jane");
    }
    expect(page.name(5).value).toBe("");
    await expectNoAxeViolations();
  });

  it("goes on to the next name with Enter instead of saving", async () => {
    const page = await open();
    await page.user.type(page.name(1), "Nana{Enter}");
    expect(document.activeElement).toBe(page.name(2));
    expect(page.sent(CREATE)).toEqual([]);
  });

  it("asks for a name before it sends anything", async () => {
    const page = await open();
    await page.add();
    expect(document.activeElement).toBe(page.name(1));
    expect(page.onAdded).not.toHaveBeenCalled();
  });

  it("sends only what is missing the second time", async () => {
    const page = await open({
      [CREATE]: [
        created,
        problemResponse(409, { detail: "Not now." }),
        created,
      ],
    });
    await page.user.type(page.name(1), "Nana");
    await page.user.type(page.name(2), "Danny");
    await page.add();
    expect((await screen.findByRole("alert")).textContent).toBe("Not now.");
    expect(page.onAdded).not.toHaveBeenCalled();
    await page.add();
    await waitFor(() => expect(page.onAdded).toHaveBeenCalledOnce());
    expect(page.sent(CREATE).map(({ givenName }) => givenName)).toEqual([
      "Nana",
      "Danny",
      "Danny",
    ]);
  });

  it("keeps a saved person and tries only their rhythm again", async () => {
    const page = await open({
      [CREATE]: created,
      [RHYTHM]: [unreachable, kept],
    });
    await page.user.type(page.name(1), "Nana");
    await page.user.selectOptions(
      screen.getByLabelText("How often, Nana"),
      "Every month",
    );
    await page.add();
    await screen.findByRole("alert");
    await page.add();
    await waitFor(() => expect(page.onAdded).toHaveBeenCalledOnce());
    expect(page.sent(CREATE)).toHaveLength(1);
    const [first, second] = page.sent(RHYTHM);
    expect(second).toEqual(first);
  });

  it("stops at the first line that gets no answer", async () => {
    const page = await open({ [CREATE]: unreachable });
    await page.user.type(page.name(1), "Nana");
    await page.user.type(page.name(2), "Danny");
    await page.add();
    expect(await screen.findAllByRole("alert")).toHaveLength(1);
    expect(page.sent(CREATE)).toHaveLength(1);
  });

  it("adds somebody whose name is taken only when asked again", async () => {
    const page = await open({
      [CREATE]: [
        problemResponse(409, { code: "possible_duplicate" }),
        created,
      ],
    });
    await page.user.type(page.name(1), "Danny");
    await page.add();
    await screen.findByRole("alert");
    await page.add();
    await waitFor(() => expect(page.onAdded).toHaveBeenCalledOnce());
    expect(page.sent(CREATE).map((body) => body.duplicateOverride)).toEqual([
      undefined,
      true,
    ]);
  });

  it("offers an import only to those who may run one", async () => {
    await open({}, "member");
    expect(screen.queryByRole("link", { name: "Import a file" })).toBeNull();
  });
});
