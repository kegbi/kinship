// @vitest-environment happy-dom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SESSION_CACHE_KEY } from "../../../lib/workspace-context.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiRoutes,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { drawShell, renderIsland } from "../../../testing/render.tsx";
import { mountNewImport, NewImport } from "./import-new.tsx";

const SESSION = "GET /api/v1/session";
const CHECK = "POST /api/v1/imports/dry-runs";
const COLUMNS = "POST /api/v1/imports/:id/mapping";
const COMMIT = "POST /api/v1/imports/:id/commit";
const REPORT = "GET /api/v1/imports/:id";
const importId = "00000000-0000-4000-8000-000000000010";

const report = (contacts: number, more: object = {}) => ({
  counts: {
    contacts,
    legacyCredentialsDiscarded: 0,
    missingFiles: 0,
    orphans: 0,
    unsupported: 0,
  },
  diagnostics: [],
  ...more,
});
const found = (contacts: number, more?: object) =>
  jsonResponse(
    { importId, report: report(contacts, more), status: "dry_run" },
    201,
  );
const preview = {
  delimiter: ";",
  headers: ["Name", "Mail", "Shoe size"],
  rowCount: 2,
  rows: [["John", "john@example.test", "43"], ["Jane", "", "38"]],
  suggested: ["givenName", "ignore", "ignore"],
};
const imported = (created: number, reused = 0, deleted = 0) =>
  jsonResponse({
    importId,
    peopleCreated: created,
    peopleReused: reused,
    peopleSkippedDeleted: deleted,
    status: "completed",
  });

const vcard = (name = "contacts.vcf") =>
  new File(["BEGIN:VCARD\nFN:Jane Doe\nEND:VCARD"], name);
const csv = new File(["Name;Mail;Shoe size\nJohn;;43"], "contacts.csv");
const monica = new File(["SET FOREIGN_KEY_CHECKS=0;"], "monica.sql");

const button = (name: string) => screen.findByRole("button", { name });
const title = (name: string) => screen.findByRole("heading", { name });

async function open(routes: ApiRoutes, search = "") {
  const api = stubApi({
    [SESSION]: jsonResponse(workspaceSession()),
    ...routes,
  });
  await renderIsland(<NewImport search={search} />);
  const user = userEvent.setup();
  return {
    api,
    choose: async (file: File) =>
      await user.upload(screen.getByLabelText("Choose a file"), file),
    user,
  };
}

describe("IMPORT-002 importing contacts", () => {
  it("reads a file, says who is in it, and brings them in", async () => {
    const commit = deferred<Response>();
    const { api, choose, user } = await open({
      [CHECK]: found(3, {
        diagnostics: [{
          code: "already-imported",
          message: "1 contact was imported before and will be reused.",
          severity: "info",
        }],
      }),
      [COMMIT]: commit.promise,
    });
    await choose(vcard());
    expect(document.activeElement).toBe(
      await title("3 people in contacts.vcf"),
    );
    await expectNoAxeViolations();
    // The session is read again after an import: it can change the time zone.
    expect(sessionStorage.getItem(SESSION_CACHE_KEY)).not.toBeNull();

    await user.click(await button("Import 2 people"));
    const dialog = await screen.findByRole("dialog");
    within(dialog).getByRole("progressbar");
    commit.resolve(imported(2, 1));

    const done = await title("2 people imported");
    await waitFor(() => expect(document.activeElement).toBe(done));
    expect(screen.queryByRole("dialog")).toBeNull();
    screen.getByText("1 person was here already.");
    expect(
      screen.getByRole("link", { name: "See the report" }).getAttribute("href"),
    ).toBe(`/app/settings/import/${importId}`);
    expect(sessionStorage.getItem(SESSION_CACHE_KEY)).toBeNull();
    expect(api.bodies().at(-1)).toEqual({ confirmed: true });
  });

  it("asks what the columns of a CSV hold, and keeps what was said when that is refused", async () => {
    const { api, choose, user } = await open({
      [CHECK]: jsonResponse({ importId, preview, status: "mapping" }, 201),
      [COLUMNS]: [
        problemResponse(400, { code: "import_mapping_invalid" }),
        found(2),
      ],
    });
    await choose(csv);
    const mail = await screen.findByRole<HTMLSelectElement>("combobox", {
      description: "john@example.test",
      name: "Mail",
    });
    await expectNoAxeViolations();
    await user.selectOptions(mail, "Email");
    await user.click(await button("Continue"));
    await screen.findByRole("alert");
    expect(mail.value).toBe("email");
    await user.click(await button("Continue"));
    await title("2 people in contacts.csv");
    expect(api.bodies().at(-1)).toEqual({
      columns: ["givenName", "email", "ignore"],
    });
  });

  it("says why a file cannot come in and takes another one", async () => {
    const { api, choose } = await open({
      [CHECK]: [
        problemResponse(400, {
          code: "import_invalid",
          detail: "Row 3 is odd.",
        }),
        found(1),
      ],
    });
    await choose(new File(["a photo"], "photo.csv.json"));
    await screen.findByRole("alert");
    expect(api.calls()).not.toContain(CHECK);
    await choose(vcard());
    await screen.findByText(/Row 3 is odd\./);
    await choose(vcard());
    await title("1 person in contacts.vcf");
  });

  it("drops what it hears about a file that was replaced", async () => {
    const slow = deferred<Response>();
    const { choose } = await open({ [CHECK]: [slow.promise, found(2)] });
    await choose(vcard("old.vcf"));
    await choose(vcard("new.vcf"));
    await title("2 people in new.vcf");
    slow.resolve(found(9));
    // Long enough for the late answer to have been read.
    await act(() => new Promise<void>((done) => setTimeout(done, 20)));
    await title("2 people in new.vcf");
  });

  it("takes over a file that was chosen before the page was ready", async () => {
    const shell = drawShell(
      "<div data-import-new-surface><input type=file></div>",
    );
    const early = shell.querySelector("input")!;
    Object.defineProperty(early, "files", { value: [vcard("early.vcf")] });
    stubApi({
      [CHECK]: found(1),
      [SESSION]: jsonResponse(workspaceSession()),
    });
    let unmount!: () => void;
    act(() => {
      unmount = mountNewImport(document, "");
    });
    await title("1 person in early.vcf");
    act(() => unmount());
  });

  it.each([
    ["at its columns", "pending", "What is in each column?"],
    ["before it came in", "dry_run", "4 people in the file"],
  ])("goes on with a file that was left %s", async (_, status, step) => {
    await open(
      {
        [REPORT]: jsonResponse({
          importId,
          report: report(4),
          status,
          ...(status === "pending" ? { preview } : {}),
        }),
      },
      `?import=${importId}`,
    );
    await title(step);
  });

  it("tries again when an earlier file did not load", async () => {
    const { user } = await open({
      [REPORT]: [
        unreachable,
        jsonResponse({ importId, report: report(4), status: "dry_run" }),
      ],
    }, `?import=${importId}`);
    await user.click(await button("Try again"));
    await title("4 people in the file");
  });

  it("points to the report of a file that has come in already", async () => {
    await open(
      {
        [REPORT]: jsonResponse({
          importId,
          report: report(4),
          status: "completed",
        }),
      },
      `?import=${importId}`,
    );
    const link = await screen.findByRole("link", { name: "See its report" });
    expect(link.getAttribute("href")).toBe(`/app/settings/import/${importId}`);
    screen.getByLabelText("Choose a file");
  });
});

describe("IMPORT-001 importing from Monica", () => {
  it("asks what the export leaves open, and keeps the answers when the import is refused", async () => {
    const debt = (sourceKey: string, reason: string) => ({
      contactName: "Jane Doe",
      direction: "i_owe",
      minorUnits: false,
      rawAmount: "12.5",
      reason,
      sourceKey,
    });
    const { api, choose, user } = await open({
      [CHECK]: found(2, {
        contactMethodTypes: {
          existingTypes: [{ id: importId, kind: "im", name: "Telegram" }],
          proposals: [{
            canCreate: true,
            count: 1,
            key: "signal",
            kind: "custom",
            name: "Signal",
          }],
        },
        monicaChoices: {
          contacts: [{
            contactName: "John Doe",
            sourceGender: "9",
            sourceKey: "4",
          }],
          currencies: ["EUR", "JPY"],
          currencyMinorUnits: { EUR: 2, JPY: 0 },
          debts: [debt("1", "Lunch"), debt("2", "Train ticket")],
          genders: [],
        },
      }),
      [COMMIT]: [problemResponse(500), imported(2)],
    });
    await choose(monica);
    const bringIn = await button("Import 2 people") as HTMLButtonElement;
    const select = (name: string, description?: string) =>
      screen.getByRole("combobox", {
        name,
        ...(description ? { description } : {}),
      });
    expect(bringIn.disabled).toBe(true);
    await expectNoAxeViolations();

    await user.selectOptions(select("Signal"), "Use Telegram");
    await user.selectOptions(select("All of them"), "EUR");
    await user.selectOptions(
      select("Jane Doe", "You owe 12.5 EUR · Train ticket"),
      "JPY",
    );
    await user.selectOptions(select("John Doe"), "Add one…");
    expect(bringIn.disabled).toBe(true);
    await user.type(
      screen.getByLabelText("New gender for John Doe"),
      "Rather not say",
    );
    const zone = select("Your time zone");
    await user.clear(zone);
    await user.type(zone, "Asia/Tokyo");
    await waitFor(() => expect(bringIn.disabled).toBe(false));

    await user.click(bringIn);
    await screen.findByRole("alert");
    await waitFor(() => expect(document.activeElement).toBe(bringIn));
    await user.click(bringIn);
    await title("2 people imported");
    const [first, second] = api.bodies().slice(-2);
    expect(second).toEqual(first);
    expect(second).toEqual({
      confirmed: true,
      contactMethodTypes: [
        { action: "map", sourceKey: "signal", typeId: importId },
      ],
      monicaChoices: {
        currencies: [
          { currencyCode: "EUR", sourceKey: "1" },
          { currencyCode: "JPY", sourceKey: "2" },
        ],
        genders: [
          { action: "create", name: "Rather not say", sourceKey: "4" },
        ],
        timezone: "Asia/Tokyo",
      },
    });
  });
});
