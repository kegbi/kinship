// @vitest-environment happy-dom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import { jsonResponse, stubApi, unreachable } from "../../../testing/api.ts";
import { ids, workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { StorageSettingsPage } from "./storage-settings.tsx";

const SESSION = "GET /api/v1/session";
const STORAGE = "GET /api/v1/settings/storage";
const session = jsonResponse(workspaceSession());

const file = {
  byteSize: 2048,
  createdAt: "2026-08-23T08:00:00.000Z",
  fileId: "00000000-0000-4000-8000-000000000004",
  filename: "care-plan.pdf",
  kind: "document",
  mimeType: "application/pdf",
  personId: ids.person,
  personName: "Ada Lovelace",
  status: "available",
  title: "Care plan",
};

function storage(
  usage: Record<string, number> = {},
  files: readonly object[] = [],
  health = "available",
) {
  return jsonResponse({
    files,
    maximumUploadBytes: 10_485_760,
    provider: { bucket: "attachments", health, name: "s3" },
    status: "ready",
    usage: {
      available: 4,
      missing: 0,
      processing: 0,
      quarantined: 0,
      totalBytes: 12_288,
      totalFiles: 4,
      ...usage,
    },
  });
}

describe("storage", () => {
  it("says how much is used, and nothing more while all is well", async () => {
    stubApi({ [SESSION]: session, [STORAGE]: storage() });
    await renderIsland(<StorageSettingsPage />);
    await screen.findByText("4 files, 12 KB in all");
    expect(screen.queryByRole("list")).toBeNull();
    await expectNoAxeViolations();
  });

  it("says what is wrong with files, and only that", async () => {
    stubApi({
      [SESSION]: session,
      [STORAGE]: storage({ missing: 1, quarantined: 2 }, [], "unavailable"),
    });
    await renderIsland(<StorageSettingsPage />);
    const problems = await screen.findAllByRole("listitem");
    expect(problems.map((row) => row.querySelector("p")?.textContent)).toEqual([
      "Files can’t be opened right now",
      "1 file is missing",
      "2 files are held back",
    ]);
  });

  it("finds a file and links the person it belongs to", async () => {
    const api = stubApi({
      [SESSION]: session,
      [`${STORAGE}?query=ada`]: storage({}, [
        file,
        { ...file, fileId: ids.user, personId: undefined, status: "missing" },
      ]),
      [`${STORAGE}?query=nobody`]: storage(),
      [STORAGE]: storage(),
    });
    await renderIsland(<StorageSettingsPage />);
    const user = userEvent.setup();
    const field = await screen.findByRole("searchbox", { name: "Find a file" });
    await user.type(field, "ada");
    const [first, second] = await screen.findAllByRole("listitem");
    expect(first!.textContent).toContain("care-plan.pdf · 2 KB");
    expect(first!.textContent).not.toContain(file.fileId);
    expect(screen.getByRole("link", { name: "Ada Lovelace" }))
      .toHaveProperty("pathname", `/app/people/${ids.person}`);
    expect(second!.textContent).toContain("Missing");
    await user.clear(field);
    expect(screen.queryByRole("listitem")).toBeNull();
    await user.type(field, "nobody");
    await screen.findByText("No file by that name.");
    // One read for the page and one for each word, however it was typed.
    expect(api.calls().filter((call) => call.includes("/storage")))
      .toHaveLength(3);
  });

  it("can be asked again after a failure, on the page and in a search", async () => {
    stubApi({
      [SESSION]: session,
      [`${STORAGE}?query=ada`]: [unreachable, storage({}, [file])],
      [STORAGE]: [unreachable, storage()],
    });
    await renderIsland(<StorageSettingsPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await user.type(await screen.findByRole("searchbox"), "ada");
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => screen.getByText("Care plan"));
  });
});
