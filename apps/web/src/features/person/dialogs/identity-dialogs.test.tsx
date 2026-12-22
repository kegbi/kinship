// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { PersonProfileIdentity } from "../../../../../../packages/contracts/generated/auth-client.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
} from "../../../testing/api.ts";
import { ids, revision } from "../../../testing/fixtures.ts";
import { openPerson, PATH, personReady } from "../person.test-helper.tsx";

const WOMAN = "00000000-0000-4000-8000-000000000041";

function open(
  routes: ApiRoutes,
  answer: () => Partial<PersonProfileIdentity> = () => ({}),
) {
  return openPerson({
    answer: () =>
      personReady({
        genderOptions: [{ archived: false, id: WOMAN, name: "Woman" }],
        person: answer(),
      }),
    routes,
  });
}

const field = (name: string | RegExp) => screen.findByRole("textbox", { name });
const button = (name: string) => screen.getByRole("button", { name });
const isClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

it("changes who somebody is in one go, and clears what was emptied", async () => {
  let person: Partial<PersonProfileIdentity> = {
    familyName: "Byron",
    nickname: "Countess",
  };
  const page = await open({
    [`PATCH ${PATH}`]: () => {
      person = { familyName: "Lovelace" };
      return jsonResponse({ person: { id: ids.person }, status: "updated" });
    },
  }, () => person);
  await page.choose("More", "Edit name and details");
  await page.fill(await field("Last name"), "Lovelace");
  await page.user.clear(await field("Nickname"));
  await page.user.selectOptions(
    screen.getByRole("combobox", { name: "Gender" }),
    "Woman",
  );
  await page.user.click(button("Save"));
  await isClosed();
  expect(page.sent(`PATCH ${PATH}`)).toEqual([{
    description: "",
    expectedUpdatedAt: revision,
    familyName: "Lovelace",
    genderOptionId: WOMAN,
    givenName: "Ada",
    isDeceased: false,
    isPartial: false,
    middleName: "",
    nickname: "",
  }]);
  expect(screen.getByRole("heading", { level: 1 }).textContent)
    .toBe("Ada Lovelace");
});

it("asks for the day somebody died, which may be left open", async () => {
  let isDeceased = false;
  const page = await open({
    [`PATCH ${PATH}`]: () => {
      isDeceased = true;
      return jsonResponse({ person: { id: ids.person }, status: "updated" });
    },
  }, () => ({ isDeceased }));
  await page.choose("More", "Edit name and details");
  await page.user.click(
    await screen.findByRole("checkbox", { name: "They have died" }),
  );
  await page.user.click(button("Save"));
  await screen.findByRole("dialog", { name: "The day they died" });
  await page.user.click(button("Cancel"));
  await isClosed();
  expect(screen.getByText("Has died")).toBeTruthy();
});

it("sends a picture only when it is one and small enough", async () => {
  const page = await open({
    [`PUT ${PATH}/avatar`]: jsonResponse({ status: "updated" }),
  });
  await page.choose("More", "Change picture");
  const picture = await screen.findByLabelText<HTMLInputElement>(/^Picture/u);
  const choose = async (name: string, type: string, size: number) => {
    // What the file dialog hides can still be dropped on the field.
    picture.accept = "";
    await page.user.upload(
      picture,
      new File([new Uint8Array(size)], name, { type }),
    );
    await page.user.click(button("Save"));
  };
  const refusal = async (words: RegExp) =>
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(words)
    );
  await choose("letter.pdf", "application/pdf", 10);
  await refusal(/JPEG/u);
  await choose("large.png", "image/png", 1024 * 1024 + 1);
  await refusal(/1 MB/u);
  await choose("small.png", "image/png", 10);
  await isClosed();
  expect(page.sent(`PUT ${PATH}/avatar`)).toHaveLength(1);
});

it("deletes somebody only for the exact words, then leaves the page", async () => {
  const go = vi.spyOn(globalThis.location, "assign")
    .mockImplementation(() => undefined);
  const page = await open({
    [`GET ${PATH}/deletion-impact`]: jsonResponse({
      impact: {
        confirmation: "DELETE Ada",
        dependentRecordPolicy: "retained",
        person: { id: ids.person, updatedAt: revision },
      },
      status: "ready",
    }),
    [`DELETE ${PATH}`]: jsonResponse({
      next: "/app/people",
      status: "deleted",
    }),
  });
  await page.choose("More", "Delete…");
  const words = await field(/DELETE Ada/u);
  await page.fill(words, "delete ada");
  await page.user.click(button("Delete"));
  await screen.findByRole("alert");
  expect(page.sent(`DELETE ${PATH}`)).toEqual([]);
  await page.fill(words, "DELETE Ada");
  await page.user.click(button("Delete"));
  await waitFor(() => expect(go).toHaveBeenCalledWith("/app/people"));
  expect(page.sent(`DELETE ${PATH}`)).toEqual([
    { confirmation: "DELETE Ada", expectedUpdatedAt: revision },
  ]);
});

it("goes ahead with deleting somebody who was changed elsewhere meanwhile", async () => {
  vi.spyOn(globalThis.location, "assign").mockImplementation(() => undefined);
  const later = "2026-12-21T16:06:00.000000Z";
  const impact = (updatedAt: string) =>
    jsonResponse({
      impact: {
        confirmation: "DELETE Ada",
        dependentRecordPolicy: "retained",
        person: { id: ids.person, updatedAt },
      },
      status: "ready",
    });
  const page = await open({
    [`GET ${PATH}/deletion-impact`]: [impact(revision), impact(later)],
    [`DELETE ${PATH}`]: [
      problemResponse(409, { code: "person_stale" }),
      jsonResponse({ next: "/app/people", status: "deleted" }),
    ],
  });
  await page.choose("More", "Delete…");
  await page.fill(await field(/DELETE Ada/u), "DELETE Ada");
  await page.user.click(button("Delete"));
  await screen.findByRole("alert");
  await page.user.click(button("Delete"));
  await isClosed();
  expect(
    page.sent(`DELETE ${PATH}`).map(({ expectedUpdatedAt }) =>
      expectedUpdatedAt
    ),
  ).toEqual([revision, later]);
});

it("says that deleting did not open, and leaves nobody deleted", async () => {
  const page = await open({
    [`GET ${PATH}/deletion-impact`]: problemResponse(503),
  });
  await page.choose("More", "Delete…");
  await screen.findByText("That didn’t open. Try again.");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("starts a merge from the page of the one who stays", async () => {
  const page = await open({
    "GET /api/v1/people": jsonResponse({
      lifecycle: "active",
      people: [],
      status: "ready",
    }),
  });
  await page.choose("More", "Merge with another person…");
  await screen.findByRole("searchbox", { name: "Who else is Ada?" });
});
