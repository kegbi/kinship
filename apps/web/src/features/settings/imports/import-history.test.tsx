// @vitest-environment happy-dom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { ImportHistory } from "./import-history.tsx";
import { ImportReportPage } from "./import-report.tsx";

const SESSION = "GET /api/v1/session";
const LIST = "GET /api/v1/imports";
const REPORT = "GET /api/v1/imports/:id";
const session = jsonResponse(workspaceSession());
const id = (n: number) => `00000000-0000-4000-8000-00000000001${n}`;

const run = (n: number, overrides: object = {}) => ({
  createdAt: "2026-08-23T10:00:00Z",
  importId: id(n),
  report: {
    counts: {
      contacts: 214,
      legacyCredentialsDiscarded: 1,
      missingFiles: 0,
      orphans: 0,
      unsupported: 0,
    },
    diagnostics: [{
      code: "missing-attachment",
      message:
        "3 attachment reference(s) will be represented as missing metadata.",
      severity: "warning",
    }],
  },
  sourceProfile: "sql_export",
  sourceSystem: "monica",
  status: "completed",
  ...overrides,
});

describe("past imports", () => {
  it("lists each with what it brought, and leads on with one nobody finished", async () => {
    stubApi({
      [LIST]: [
        unreachable,
        jsonResponse({
          imports: [
            run(1, {
              preview: {
                delimiter: ";",
                headers: ["Name"],
                rowCount: 4,
                rows: [],
                suggested: ["givenName"],
              },
              sourceProfile: "csv",
              sourceSystem: "csv",
              status: "pending",
            }),
            run(2),
          ],
        }),
      ],
      [SESSION]: session,
    });
    await renderIsland(<ImportHistory />);
    await userEvent.setup().click(
      await screen.findByRole("button", { name: "Try again" }),
    );
    const unfinished = await screen.findByRole("link", { name: /4 rows/ });
    const finished = screen.getByRole("link", {
      name: /214 people, 1 to look at/,
    });
    expect(unfinished.getAttribute("href")).toBe(
      `/app/settings/import/new?import=${id(1)}`,
    );
    expect(finished.getAttribute("href")).toBe(`/app/settings/import/${id(2)}`);
    await expectNoAxeViolations();
  });

  it("says nothing about past imports when there are none", async () => {
    const api = stubApi({
      [LIST]: jsonResponse({ imports: [] }),
      [SESSION]: session,
    });
    const { island } = await renderIsland(<ImportHistory />);
    await expect.poll(() => api.calls()).toContain(LIST);
    await expect.poll(() => island.textContent).toBe("");
  });
});

describe("an import's report", () => {
  const open = async (answer: Response) => {
    stubApi({ [REPORT]: answer, [SESSION]: session });
    await renderIsland(
      <ImportReportPage pathname={`/app/settings/import/${id(3)}`} />,
    );
  };

  it("says what came in and what to look at", async () => {
    await open(jsonResponse(run(3)));
    await screen.findByText("214 people");
    screen.getByText(/^3 photos or files/);
    await expectNoAxeViolations();
  });

  it("goes on with a file that has not come in", async () => {
    await open(jsonResponse(run(3, { status: "dry_run" })));
    const link = await screen.findByRole("link", { name: "Continue" });
    expect(link.getAttribute("href")).toBe(
      `/app/settings/import/new?import=${id(3)}`,
    );
  });

  it("says when there is no such import", async () => {
    await open(problemResponse(404, { code: "import_not_found" }));
    await screen.findByRole("alert");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
