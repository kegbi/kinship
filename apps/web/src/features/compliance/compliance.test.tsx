// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../testing/a11y.ts";
import {
  type ApiRoutes,
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../testing/api.ts";
import { renderIsland } from "../../testing/render.tsx";
import { SESSION_CACHE_KEY } from "../../lib/workspace-context.ts";
import { ComplianceReview } from "./compliance.tsx";

const REQUIRED = "GET /api/v1/legal-requirements";
const ACCEPT = "POST /api/v1/legal-acceptances";
const SIGN_OUT = "POST /api/v1/sign-out";

const terms = {
  content: "The terms, word for word.",
  documentType: "terms",
  id: "00000000-0000-4000-8000-000000000101",
  publishedAt: "2026-08-23T09:00:00.000Z",
  version: "2026-08",
};
const privacy = {
  ...terms,
  documentType: "privacy",
  id: "00000000-0000-4000-8000-000000000102",
};
const required = (...documents: object[]) =>
  jsonResponse({ documents, status: "ready" });

/** Opens the review on the way to the journal. */
async function open(routes: ApiRoutes) {
  history.replaceState({}, "", "/app/compliance?next=%2Fapp%2Fjournal");
  const api = stubApi(routes);
  const navigate = vi.fn();
  await renderIsland(<ComplianceReview navigate={navigate} />);
  await screen.findByRole("button", { name: /Accept|Try again/ });
  return { api, navigate };
}

const title = (name: string) =>
  screen.findByRole("heading", { level: 2, name });
const tick = () => screen.getByRole<HTMLInputElement>("checkbox");
const accept = () =>
  screen.getByRole<HTMLButtonElement>("button", {
    name: "Accept and continue",
  });

beforeEach(() => sessionStorage.clear());

describe("GOVERNANCE-001 the legal review", () => {
  it("takes one document at a time, each with its own tick, then goes on", async () => {
    const { api, navigate } = await open({
      [ACCEPT]: jsonResponse({ status: "accepted" }, 201),
      [REQUIRED]: [required(terms, privacy), required(privacy), required()],
    });
    await title("Terms of service");
    expect(screen.getByText(terms.content)).toBeTruthy();
    await expectNoAxeViolations();
    expect(accept().disabled).toBe(true);
    await userEvent.click(tick());
    await userEvent.click(accept());

    const second = await title("Privacy policy");
    await waitFor(() => expect(document.activeElement).toBe(second));
    expect(tick().checked).toBe(false);
    expect(accept().disabled).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    await userEvent.click(tick());
    await userEvent.click(accept());

    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/app/journal"));
    expect(api.bodies()).toEqual([
      { documentId: terms.id },
      { documentId: privacy.id },
    ]);
  });

  it("lets the next page ask who is reading, or it would send them back", async () => {
    // What the page before this one remembers says that the terms are open.
    sessionStorage.setItem(SESSION_CACHE_KEY, "{}");
    const { navigate } = await open({
      [ACCEPT]: jsonResponse({ status: "accepted" }, 201),
      [REQUIRED]: [required(terms), required()],
    });
    await userEvent.click(tick());
    await userEvent.click(accept());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/app/journal"));
    expect(sessionStorage.getItem(SESSION_CACHE_KEY)).toBeNull();
  });

  it("asks again when a newer version came out meanwhile", async () => {
    await open({
      [ACCEPT]: problemResponse(409),
      [REQUIRED]: [required(terms), required({ ...terms, version: "2026-09" })],
    });
    await userEvent.click(tick());
    await userEvent.click(accept());
    expect(await screen.findByText("Version 2026-09")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(tick().checked).toBe(false);
  });

  it("keeps the tick when an acceptance wasn’t saved", async () => {
    const { navigate } = await open({
      [ACCEPT]: unreachable,
      [REQUIRED]: required(terms),
    });
    await userEvent.click(tick());
    await userEvent.click(accept());
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(tick().checked).toBe(true);
    expect(accept().disabled).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("lets nobody past when what is required can’t be read", async () => {
    const { navigate } = await open({
      [REQUIRED]: [unreachable, required(terms)],
    });
    expect(navigate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await title("Terms of service")).toBeTruthy();
  });

  it("signs out on “Not now”, and says so when that failed", async () => {
    const { navigate } = await open({
      [REQUIRED]: required(terms),
      [SIGN_OUT]: [
        unreachable,
        jsonResponse({ next: "/auth/sign-in", status: "signed-out" }),
      ],
    });
    const leave = () =>
      userEvent.click(screen.getByRole("button", { name: "Not now" }));
    await leave();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    await leave();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/auth/sign-in"));
  });
});
