// @vitest-environment happy-dom

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  jsonResponse,
  problemResponse,
  stubApi,
  unreachable,
} from "../../../testing/api.ts";
import { element } from "../../../testing/render.tsx";
import { drawPage, fill } from "../auth-pages.test-helper.ts";
import {
  mountMfa,
  mountRecovery,
  mountReset,
  mountSignIn,
} from "./auth-forms.ts";

const SIGN_IN = "POST /api/v1/sessions";
const CODE = "POST /api/v1/mfa-challenges";
const RECOVER = "POST /api/v1/password-reset-requests";
const RESET = "POST /api/v1/password-resets";
const INVITED_SIGN_IN = "POST /api/v1/workspace-invitations/authenticate";
const INVITED_CODE = "POST /api/v1/workspace-invitations/mfa";

const signedIn = () => jsonResponse({ next: "/app", status: "authenticated" });
const codeNeeded = () =>
  jsonResponse({ next: "/auth/mfa", status: "mfa-required" }, 202);

const status = () => screen.getByRole("status");
const button = () => screen.getByRole<HTMLButtonElement>("button");

/** Draws `page` at `address` and starts its script. */
function open(
  page: string,
  mount: (form: HTMLFormElement, navigate: (path: string) => void) => void,
  address = `/${page}`,
) {
  history.replaceState({}, "", address);
  drawPage(page);
  const navigate = vi.fn();
  mount(element<HTMLFormElement>("form"), navigate);
  return navigate;
}

const openSignIn = (address?: string) =>
  open("auth/sign-in", mountSignIn, address);
const openCode = (address?: string) => open("auth/mfa", mountMfa, address);

/** Presses the page's button and waits until the attempt has settled. */
async function submit(): Promise<void> {
  fireEvent.submit(element("form"));
  await waitFor(() => expect(button().disabled).toBe(false));
}

/** What the page says to each of `count` attempts. */
async function answers(count: number): Promise<Set<string>> {
  const said = new Set<string>();
  for (let attempt = 0; attempt < count; attempt += 1) {
    await submit();
    said.add(status().textContent!);
    expect(document.activeElement).toBe(status());
  }
  return said;
}

function signInAs(email: string, password: string): void {
  fill(screen.getByLabelText("Email"), email);
  fill(screen.getByLabelText("Password"), password);
}

beforeEach(() => sessionStorage.clear());

// FER-13: a submission before its script listens would be a native POST, which
// the gateway answers 405.
it.each([
  ["auth/sign-in", mountSignIn],
  ["auth/mfa", mountMfa],
  ["auth/forgot-password", mountRecovery],
  ["auth/reset-password", mountReset],
])("%s takes no submission before its script listens", (page, mount) => {
  drawPage(page);
  expect(button().disabled).toBe(true);
  open(page, mount, `/${page}?token=reset-token`);
  expect(button().disabled).toBe(false);
});

describe("AUTH-003 signing in", () => {
  it("sends what was typed and the choice to stay signed in, then goes on", async () => {
    const api = stubApi({ [SIGN_IN]: signedIn() });
    const navigate = openSignIn();
    sessionStorage.setItem("kinship.session", "somebody else");
    signInAs(" Ada@Example.test ", "secret");
    await submit();
    fireEvent.click(screen.getByLabelText("Keep me signed in"));
    await submit();

    const typed = { email: "ada@example.test", password: "secret" };
    expect(api.bodies()).toEqual([
      { ...typed, remember: true },
      { ...typed, remember: false },
    ]);
    expect(navigate).toHaveBeenCalledWith("/app");
    expect(sessionStorage.getItem("kinship.session")).toBeNull();
  });

  it("says what went wrong, tells the reasons apart, and keeps what was typed", async () => {
    stubApi({
      [SIGN_IN]: [
        problemResponse(401, { code: "invalid_credentials" }),
        problemResponse(403, { code: "membership_inactive" }),
        problemResponse(429, { code: "authentication_rate_limited" }),
        unreachable,
      ],
    });
    const navigate = openSignIn();
    signInAs("ada@example.test", "wrong");

    expect((await answers(4)).size).toBe(4);
    expect(screen.getByLabelText<HTMLInputElement>("Email").value).toBe(
      "ada@example.test",
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it("[REL-136] carries the choice to stay signed in to the code's page", async () => {
    const api = stubApi({ [CODE]: signedIn(), [SIGN_IN]: codeNeeded() });
    const signIn = openSignIn();
    fireEvent.click(screen.getByLabelText("Keep me signed in"));
    await submit();
    expect(signIn).toHaveBeenCalledWith("/auth/mfa");

    const code = openCode();
    fill(screen.getByLabelText("Code"), " 123456 ");
    await submit();
    expect(api.bodies()[1]).toEqual({ factor: "123456", remember: false });
    expect(code).toHaveBeenCalledWith("/app");
  });

  it("tells a wrong code, an expired step, and a lost connection apart", async () => {
    stubApi({
      [CODE]: [
        problemResponse(401, { code: "invalid_mfa" }),
        problemResponse(401, { code: "mfa_challenge_expired" }),
        unreachable,
      ],
    });
    openCode();
    expect((await answers(3)).size).toBe(3);
  });

  it("APR-005 signs in where the browser blocks storage", async () => {
    const blocked = () => {
      throw new DOMException("Disabled", "SecurityError");
    };
    vi.stubGlobal("sessionStorage", {
      getItem: blocked,
      removeItem: blocked,
      setItem: blocked,
    });
    try {
      stubApi({ [CODE]: signedIn(), [SIGN_IN]: codeNeeded() });
      const signIn = openSignIn();
      await submit();
      expect(signIn).toHaveBeenCalledWith("/auth/mfa");
      const code = openCode();
      await submit();
      expect(code).toHaveBeenCalledWith("/app");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("AUTH-002 signing in to accept an invitation", () => {
  it("takes the token out of the address and goes back to the invitation", async () => {
    const api = stubApi({ [INVITED_SIGN_IN]: signedIn() });
    const navigate = openSignIn("/auth/sign-in#invite=private-token");
    expect(location.hash).toBe("");
    expect(document.body.innerHTML).not.toContain("private-token");
    // It always starts the default session, so there is nothing to choose.
    expect(screen.queryByLabelText("Keep me signed in")?.closest("[hidden]"))
      .toBeTruthy();
    // Whoever has no account yet takes the invitation along.
    fireEvent.click(screen.getByRole("link", { name: "Create an account" }));
    expect(navigate)
      .toHaveBeenCalledWith("/auth/sign-up#invite=private-token");
    await submit();
    expect(api.bodies()).toMatchObject([{ token: "private-token" }]);
    expect(navigate).toHaveBeenCalledWith("/invite/continue");
  });

  it("goes back to it after the code too", async () => {
    stubApi({ [INVITED_CODE]: signedIn(), [INVITED_SIGN_IN]: codeNeeded() });
    const signIn = openSignIn("/auth/sign-in#invite=private-token");
    await submit();
    expect(signIn).toHaveBeenCalledWith("/auth/mfa#invitation");
    const code = openCode("/auth/mfa#invitation");
    expect(location.hash).toBe("");
    await submit();
    expect(code).toHaveBeenCalledWith("/invite/continue");
  });
});

describe("AUTH-003 a forgotten password", () => {
  it("keeps the form after an answer and after a failure", async () => {
    const api = stubApi({
      [RECOVER]: [
        unreachable,
        problemResponse(400),
        jsonResponse({ status: "accepted" }, 202),
      ],
    });
    open("auth/forgot-password", mountRecovery);
    fill(screen.getByLabelText("Email"), "Ada@Example.test");
    expect((await answers(3)).size).toBe(3);
    expect(api.bodies()[2]).toEqual({ email: "ada@example.test" });
  });

  it("saves the new password with the link's token, which leaves the address", async () => {
    const api = stubApi({
      [RESET]: jsonResponse({ next: "/auth/sign-in", status: "reset" }),
    });
    const navigate = open(
      "auth/reset-password",
      mountReset,
      "/auth/reset-password?token=reset-token",
    );
    expect(location.search).toBe("");
    fill(screen.getByLabelText("New password"), "a long enough password");
    await submit();
    expect(api.bodies()).toEqual([
      { password: "a long enough password", token: "reset-token" },
    ]);
    expect(navigate).toHaveBeenCalledWith("/auth/sign-in");
  });

  it("tells a short password, a spent link, and a failure apart", async () => {
    stubApi({
      [RESET]: [
        problemResponse(400),
        problemResponse(410, { code: "password_reset_expired" }),
        problemResponse(503),
      ],
    });
    open(
      "auth/reset-password",
      mountReset,
      "/auth/reset-password?token=reset-token",
    );
    const said = await answers(1);
    fill(screen.getByLabelText("New password"), "a long enough password");
    for (const words of await answers(2)) said.add(words);
    expect(said.size).toBe(3);
  });

  it("shows no form without a token", () => {
    open("auth/reset-password", mountReset, "/auth/reset-password");
    expect(screen.queryByRole("button")).toBeNull();
    expect(status().textContent).not.toBe("");
  });
});
