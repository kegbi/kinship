// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { ExportsPage } from "./exports.tsx";

const SESSION = "GET /api/v1/session";
const LIST = "GET /api/v1/exports";
const CREATE = "POST /api/v1/exports";
const DOWNLOAD = "POST /api/v1/exports/:id/downloads";

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

function run(overrides: Record<string, unknown> = {}, people = 26) {
  return {
    completedAt: inDays(0),
    createdAt: inDays(0),
    expiresAt: inDays(7),
    exportId: "00000000-0000-4000-8000-000000000004",
    format: "csv",
    manifest: {
      attachments: { count: 0, items: [], sha256: "a".repeat(64) },
      limitations: [],
      profile: "csv",
      rows: { people: { count: people, sha256: "b".repeat(64) } },
      version: 1,
    },
    status: "completed",
    ...overrides,
  };
}

const session = jsonResponse(workspaceSession({
  session: {
    expiresAt: inDays(1),
    recentlyAuthenticatedUntil: inDays(1),
    remembered: false,
  },
}));
const listed = (...exports: object[]) => jsonResponse({ exports });
const link = (request: { readonly params: Readonly<Record<string, string>> }) =>
  jsonResponse({
    expiresAt: inDays(1),
    href: `/download/${request.params.id}`,
    status: "ready",
  }, 201);

/** The addresses the page starts to download, in order. */
function downloads(): string[] {
  const started: string[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      started.push(new URL(this.href).pathname);
    });
  onTestFinished(() => click.mockRestore());
  return started;
}

const button = (name: string) => screen.findByRole("button", { name });

describe("export", () => {
  it("makes the chosen file, starts its download, and lists it", async () => {
    const started = downloads();
    const api = stubApi({
      [CREATE]: jsonResponse(run({ format: "vcard" }), 201),
      [DOWNLOAD]: link,
      [LIST]: listed(),
      [SESSION]: session,
    });
    await renderIsland(<ExportsPage />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("radio", { name: "Address book (vCard)" }),
    );
    await expectNoAxeViolations();
    await user.click(await button("Export"));
    const row = await screen.findByRole("listitem");
    expect(row.textContent).toContain("Address book (vCard)");
    expect(row.textContent).toContain("26 people");
    await waitFor(() =>
      expect(started).toEqual([`/download/${run().exportId}`])
    );
    expect(api.bodies()).toEqual([{ format: "vcard" }]);
  });

  it("asks for the password once the server does, and sends it", async () => {
    downloads();
    const api = stubApi({
      [CREATE]: [
        problemResponse(403, {
          code: "reauthentication_required",
          detail: "Enter your current password to continue.",
        }),
        jsonResponse(run(), 201),
      ],
      [DOWNLOAD]: link,
      [LIST]: listed(),
      [SESSION]: session,
    });
    await renderIsland(<ExportsPage />);
    const user = userEvent.setup();
    await user.click(await button("Export"));
    const password = await screen.findByLabelText("Current password");
    expect(document.activeElement).toBe(password);
    await user.type(password, "correct horse{Enter}");
    await screen.findByRole("listitem");
    expect(api.bodies()).toEqual([
      { format: "csv" },
      { format: "csv", password: "correct horse" },
    ]);
    expect(screen.queryByLabelText("Current password")).toBeNull();
  });

  it("says why no file came and can be tried again", async () => {
    stubApi({
      [CREATE]: [
        problemResponse(413, { code: "export_too_large" }),
        unreachable,
      ],
      [LIST]: listed(),
      [SESSION]: session,
    });
    await renderIsland(<ExportsPage />);
    const user = userEvent.setup();
    await user.click(await button("Export"));
    expect((await screen.findByRole("alert")).textContent).toContain("500");
    await user.click(await button("Export"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Try again")
    );
  });

  it("offers a past file for as long as it is kept", async () => {
    const started = downloads();
    const kept = "00000000-0000-4000-8000-000000000005";
    stubApi({
      [DOWNLOAD]: [link, problemResponse(404)],
      [LIST]: listed(
        run({ exportId: kept, format: "json" }, 1),
        run({ createdAt: inDays(-9), expiresAt: inDays(-2) }),
        run({
          exportId: "00000000-0000-4000-8000-000000000006",
          expiresAt: undefined,
          status: "failed",
        }),
      ),
      [SESSION]: session,
    });
    await renderIsland(<ExportsPage />);
    const user = userEvent.setup();
    const [first, ...others] = await screen.findAllByRole("listitem");
    for (const row of others) {
      expect(within(row).queryByRole("button")).toBeNull();
    }
    const press = within(first!).getByRole("button", { name: "Download" });
    await user.click(press);
    await waitFor(() => expect(started).toEqual([`/download/${kept}`]));
    await user.click(press);
    await screen.findByRole("alert");
  });

  it("reads the past exports again when they did not load", async () => {
    stubApi({ [LIST]: [unreachable, listed(run())], [SESSION]: session });
    await renderIsland(<ExportsPage />);
    await userEvent.setup().click(await button("Try again"));
    await screen.findByRole("listitem");
  });
});
