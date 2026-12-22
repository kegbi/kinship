// @vitest-environment happy-dom

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { PersonFile } from "../../../../../packages/contracts/generated/auth-client.ts";
import { type ApiRoutes, jsonResponse } from "../../testing/api.ts";
import { ids, revision } from "../../testing/fixtures.ts";
import { openPerson, PATH, personReady } from "./person.test-helper.tsx";

const FILE = "00000000-0000-4000-8000-000000000801";
const FILES = `${PATH}/files`;
const lease = {
  byteSize: 48_000,
  createdAt: revision,
  fileId: FILE,
  kind: "document",
  personId: ids.person,
  status: "available",
  title: "Lease",
} as PersonFile;

/** The page with whatever `known` holds at each read. */
const open = (
  known: { archived?: boolean; files: readonly PersonFile[] },
  routes: ApiRoutes = {},
) =>
  openPerson({
    answer: () =>
      personReady({
        archived: known.archived ?? false,
        summary: {
          recordCounts: { debts: 0, files: known.files.length, gifts: 0 },
        },
      }),
    routes: {
      [`GET ${FILES}`]: () =>
        jsonResponse({ files: known.files, status: "ready" }),
      [`GET ${PATH}/gifts`]: jsonResponse({
        debts: [],
        gifts: [],
        recurringDebts: [],
        status: "ready",
      }),
      ...routes,
    },
  });

const button = (name: string) => screen.getByRole("button", { name });
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

it("keeps a document under its name, or the one it is given", async () => {
  const known = { files: [lease] };
  const page = await open(known, {
    [`POST ${FILES}`]: jsonResponse({ file: lease, status: "created" }, 201),
  });
  await page.user.click(button("File"));
  await page.user.click(await screen.findByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/first/u);
  const input = screen.getByLabelText(/^File/u);
  const title = screen.getByRole<HTMLInputElement>("textbox", {
    name: "Title",
  });
  const pdf = (name: string) =>
    new File([name], name, { type: "application/pdf" });
  await page.user.upload(input, pdf("draft.pdf"));
  expect(title.value).toBe("draft");
  await page.user.upload(input, pdf("contract.pdf"));
  expect(title.value).toBe("contract");
  await page.fill(title, "Our contract");
  await page.user.upload(input, pdf("signed.pdf"));
  await page.user.click(button("Save"));
  await isClosed();
  const sent = page.api.requests()
    .find(({ method, url }) => method === "POST" && url.pathname === FILES)!;
  expect(sent.body).toHaveProperty("name", "signed.pdf");
  expect(sent.headers.get("X-File-Title")).toBe("Our%20contract");
});

it("does not send a file that is too large", async () => {
  const page = await open({ files: [lease] });
  await page.user.click(button("File"));
  const film = new File(["film"], "film.pdf", { type: "application/pdf" });
  Object.defineProperty(film, "size", { value: 11 * 1024 * 1024 });
  await page.user.upload(await screen.findByLabelText(/^File/u), film);
  fireEvent.submit(button("Save").closest("form")!);
  expect((await screen.findByRole("alert")).textContent).toMatch(/10 MB/u);
});

it("deletes a file after one question", async () => {
  const scan = { ...lease, fileId: ids.user, title: "Scan" };
  const known = { files: [lease, scan] };
  const page = await open(known, {
    [`DELETE ${FILES}/${FILE}`]: () => {
      known.files = [scan];
      return jsonResponse({ fileId: FILE, status: "deleted" });
    },
  });
  await page.choose("More for Lease", "Delete");
  await page.user.click(
    within(await screen.findByRole("alertdialog"))
      .getByRole("button", { name: "Delete file" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() =>
    expect(document.activeElement?.textContent).toBe("Photos and documents")
  );
  expect(screen.queryByText("Lease")).toBeNull();
});

it("says why a file is held back, and offers no way into it", async () => {
  await open({
    archived: true,
    files: [{ ...lease, status: "quarantined" }],
  });
  screen.getByText(/didn’t pass the safety check/u);
  expect(screen.queryByRole("link", { name: "Lease" })).toBeNull();
  expect(screen.queryByRole("button", { name: "More for Lease" })).toBeNull();
});
