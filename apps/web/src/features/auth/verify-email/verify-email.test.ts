// @vitest-environment happy-dom

import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { drawPage } from "../auth-pages.test-helper.ts";
import { mountEmailVerification } from "./verify-email.ts";

const VERIFY = "POST /api/v1/email-verifications";

/** Opens the link from the email and waits for what it came to. */
async function open(search = "?token=private-token") {
  history.replaceState({}, "", `/auth/verify-email${search}`);
  drawPage("auth/verify-email");
  const navigate = vi.fn();
  await mountEmailVerification(navigate);
  expect(location.search).toBe("");
  return navigate;
}

const links = () =>
  screen.queryAllByRole("link").map((link) => link.getAttribute("href"));

describe("AUTH-001 confirming an email address", () => {
  // SECA-01: a link opened in a browser other than the one that registered
  // confirms the address but not the password, so the owner chooses one.
  it.each([
    ["verified", "/app"],
    ["password-required", "/auth/reset-password?token=reset-token"],
  ])("goes on once it is %s", async (status, next) => {
    const api = stubApi({ [VERIFY]: jsonResponse({ next, status }) });
    expect(await open()).toHaveBeenCalledWith(next);
    expect(api.bodies()).toEqual([{ token: "private-token" }]);
    expect(links()).toEqual([]);
  });

  it("offers a new account or signing in when the link cannot work", async () => {
    stubApi({
      [VERIFY]: problemResponse(410, { code: "verification_expired" }),
    });
    for (const search of ["?token=private-token", ""]) {
      expect(await open(search)).not.toHaveBeenCalled();
      expect(links()).toEqual(["/auth/sign-up", "/auth/sign-in"]);
      expect(document.activeElement).toBe(screen.getByRole("status"));
    }
  });

  it("offers neither when nothing answered: the link may still work", async () => {
    stubApi({ [VERIFY]: unreachable });
    await open();
    expect(links()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole("status"));
  });
});
