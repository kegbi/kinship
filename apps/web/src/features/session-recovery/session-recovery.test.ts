// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, jsonResponse, problemResponse } from "../../testing/api.ts";
import { installSessionRecovery } from "./session-recovery.ts";
import { sessionDialog } from "./session-sign-in.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WORKSPACE = "33333333-3333-4333-8333-333333333333";

const ended = () => problemResponse(401, { code: "session_invalid" });
const authenticated = () =>
  jsonResponse({
    member: { id: "m", role: "owner" },
    next: "/app",
    status: "authenticated",
    workspace: { id: WORKSPACE, name: "Home" },
  });
const session = (userId = USER) =>
  jsonResponse({ principal: { userId }, status: "authenticated" });

type Route = (request: Request) => Response | Promise<Response>;

/** Stubs `fetch` with a router and records each request's method and path. */
function stubFetch(routes: Record<string, Route | Route[]>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async function (
      this: unknown,
      input: RequestInfo | URL,
      init?: RequestInit,
    ) {
      // A browser's native `fetch` throws when called as a method of anything
      // but the window.
      if (this !== undefined && this !== globalThis) {
        throw new TypeError(
          "Failed to execute 'fetch' on 'Window': Illegal invocation",
        );
      }
      const request = input instanceof Request
        ? input
        : new Request(new URL(String(input), "http://kinship.test"), init);
      const key = `${request.method} ${new URL(request.url).pathname}`;
      calls.push(key);
      const route = routes[key];
      if (!route) throw new Error(`unrouted ${key}`);
      const handler = Array.isArray(route) ? route.shift() : route;
      if (!handler) throw new Error(`exhausted ${key}`);
      return await handler(request);
    }),
  );
  return calls;
}

const stops: Array<() => void> = [];

function install(
  options: { reload?: () => void; loadDialog?: () => Promise<unknown> } = {},
) {
  const loadDialog = vi.fn(options.loadDialog ?? (() => Promise.resolve()));
  const reload = vi.fn(options.reload ?? (() => undefined));
  const uninstall = installSessionRecovery({
    loadDialog,
    reload,
    userId: USER,
    workspaceId: WORKSPACE,
  });
  stops.push(uninstall);
  return { loadDialog, reload, uninstall };
}

const credentials = { email: "ada@example.test", password: "secret" };

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.unstubAllGlobals();
});

describe("session recovery", () => {
  it("opens one dialog on a lost session, signs in, and replays the request once", async () => {
    const calls = stubFetch({
      "POST /api/v1/people": [ended, () => jsonResponse({ id: "p" }, 201)],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    const { loadDialog, uninstall } = install();
    const answer = fetch("/api/v1/people", { body: "{}", method: "POST" });
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    expect(loadDialog).toHaveBeenCalledTimes(1);
    await sessionDialog.submitCredentials(credentials);
    const response = await answer;
    expect(response.status).toBe(201);
    expect(calls).toEqual([
      "POST /api/v1/people",
      "POST /api/v1/sessions",
      "GET /api/v1/session",
      "POST /api/v1/people",
    ]);
    expect(sessionDialog.getState().phase).toBe("closed");
    uninstall();
  });

  it("replays a lost request only once", async () => {
    const calls = stubFetch({
      "GET /api/v1/people": [ended, ended],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    const { uninstall } = install();
    const answer = fetch("/api/v1/people");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    expect((await answer).status).toBe(401);
    expect(calls.filter((call) => call === "GET /api/v1/people")).toHaveLength(
      2,
    );
    uninstall();
  });

  it("queues concurrent lost requests behind the one dialog", async () => {
    const calls = stubFetch({
      "GET /api/v1/tasks": [ended, () => jsonResponse({ ok: 1 })],
      "GET /api/v1/people": [ended, () => jsonResponse({ ok: 2 })],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    const { loadDialog, uninstall } = install();
    const first = fetch("/api/v1/tasks");
    const second = fetch("/api/v1/people");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await new Promise((resolve) => setTimeout(resolve));
    await sessionDialog.submitCredentials(credentials);
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect(loadDialog).toHaveBeenCalledTimes(1);
    expect(calls.filter((call) => call === "POST /api/v1/sessions"))
      .toHaveLength(1);
    uninstall();
  });

  it("replays a request whose 401 arrives after someone signed in again", async () => {
    const late = deferred<Response>();
    const calls = stubFetch({
      "GET /api/v1/slow": [() => late.promise, () => jsonResponse({ ok: 1 })],
      "GET /api/v1/tasks": [ended, () => jsonResponse({ ok: 2 })],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    const { loadDialog, uninstall } = install();
    const slow = fetch("/api/v1/slow");
    const first = fetch("/api/v1/tasks");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    await first;
    late.resolve(ended());
    expect((await slow).status).toBe(200);
    expect(loadDialog).toHaveBeenCalledTimes(1);
    expect(calls.filter((call) => call === "POST /api/v1/sessions"))
      .toHaveLength(1);
    uninstall();
  });

  it("leaves the failed answer to the feature when the dialog is cancelled", async () => {
    const calls = stubFetch({ "GET /api/v1/people": ended });
    const { uninstall } = install();
    const answer = fetch("/api/v1/people");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    sessionDialog.cancel();
    const response = await answer;
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "session_invalid" });
    expect(calls).toEqual(["GET /api/v1/people"]);
    expect(sessionDialog.getState().phase).toBe("closed");
    uninstall();
  });

  it("keeps the dialog open with the reason when the credentials are refused", async () => {
    stubFetch({
      "GET /api/v1/people": [ended, () => jsonResponse({ ok: true })],
      "POST /api/v1/sessions": [
        () => problemResponse(401, { code: "invalid_credentials" }),
        authenticated,
      ],
      "GET /api/v1/session": () => session(),
    });
    const { uninstall } = install();
    const answer = fetch("/api/v1/people");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    expect(sessionDialog.getState()).toEqual({
      error: "The email address or password is incorrect.",
      phase: "credentials",
    });
    await sessionDialog.submitCredentials(credentials);
    expect((await answer).status).toBe(200);
    uninstall();
  });

  it("asks for the second factor before replaying", async () => {
    const calls = stubFetch({
      "GET /api/v1/people": [ended, () => jsonResponse({ ok: true })],
      "POST /api/v1/sessions": () =>
        jsonResponse({ next: "/auth/mfa", status: "mfa-required" }),
      "POST /api/v1/mfa-challenges": [
        () => problemResponse(401, { code: "mfa_invalid" }),
        authenticated,
      ],
      "GET /api/v1/session": () => session(),
    });
    const { uninstall } = install();
    const answer = fetch("/api/v1/people");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    expect(sessionDialog.getState().phase).toBe("mfa");
    await sessionDialog.submitMfa("000000");
    expect(sessionDialog.getState()).toEqual({
      error: "That authenticator or recovery code is not valid.",
      phase: "mfa",
    });
    await sessionDialog.submitMfa("123456");
    expect((await answer).status).toBe(200);
    expect(calls.at(-1)).toBe("GET /api/v1/people");
    uninstall();
  });

  it("reloads instead of replaying when a different member signs in", async () => {
    const calls = stubFetch({
      "GET /api/v1/people": ended,
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(OTHER),
    });
    const { reload, uninstall } = install();
    const answer = fetch("/api/v1/people");
    const settled = vi.fn();
    void answer.then(settled);
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionDialog.getState().phase).toBe("reloading");
    await new Promise((resolve) => setTimeout(resolve));
    expect(settled).not.toHaveBeenCalled();
    expect(calls.filter((call) => call === "GET /api/v1/people")).toHaveLength(
      1,
    );
    uninstall();
  });

  it("does not intercept permission denials, step-up, or the sign-in calls themselves", async () => {
    const calls = stubFetch({
      "GET /api/v1/forbidden": () =>
        problemResponse(403, { code: "forbidden" }),
      "POST /api/v1/export": () =>
        problemResponse(401, { code: "reauthentication_required" }),
      "GET /api/v1/session": ended,
      "POST /api/v1/sessions": ended,
      "POST /api/v1/application-entry": ended,
      "GET /other/path": ended,
      "GET /api/v1/plain": () => problemResponse(401, { code: "other" }),
    });
    const { loadDialog, uninstall } = install();
    for (
      const [path, status] of [
        ["/api/v1/forbidden", 403],
        ["/api/v1/export", 401],
        ["/api/v1/session", 401],
        ["/api/v1/sessions", 401],
        ["/api/v1/application-entry", 401],
        ["/other/path", 401],
        ["/api/v1/plain", 401],
      ] as const
    ) {
      const method = path === "/api/v1/export" || path.endsWith("sessions") ||
          path.endsWith("entry")
        ? "POST"
        : "GET";
      expect((await fetch(path, { method })).status).toBe(status);
    }
    expect(calls).toHaveLength(7);
    expect(loadDialog).not.toHaveBeenCalled();
    expect(sessionDialog.getState().phase).toBe("closed");
    uninstall();
  });

  it("falls back to the feature's own error when the dialog cannot load", async () => {
    stubFetch({ "GET /api/v1/people": ended });
    const { uninstall } = install({
      loadDialog: () => Promise.reject(new Error("offline")),
    });
    expect((await fetch("/api/v1/people")).status).toBe(401);
    expect(sessionDialog.getState().phase).toBe("closed");
    uninstall();
  });

  it("restores fetch and closes the dialog when uninstalled", async () => {
    stubFetch({ "GET /api/v1/people": ended });
    const before = globalThis.fetch;
    const { uninstall } = install();
    expect(globalThis.fetch).not.toBe(before);
    const answer = fetch("/api/v1/people");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    uninstall();
    expect(globalThis.fetch).toBe(before);
    expect((await answer).status).toBe(401);
    expect(sessionDialog.getState().phase).toBe("closed");
  });

  it("replays a FormData body", async () => {
    const bodies: string[] = [];
    stubFetch({
      "POST /api/v1/upload": [ended, async (request) => {
        bodies.push(String((await request.formData()).get("note")));
        return jsonResponse({ ok: true });
      }],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    install();
    const form = new FormData();
    form.set("note", "kept");
    const answer = fetch("/api/v1/upload", { body: form, method: "POST" });
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    expect((await answer).status).toBe(200);
    expect(bodies).toEqual(["kept"]);
  });

  it("replays a Request input with its body", async () => {
    const bodies: string[] = [];
    stubFetch({
      "POST /api/v1/notes": [ended, async (request) => {
        bodies.push(await request.text());
        return jsonResponse({ ok: true });
      }],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    install();
    const answer = fetch(
      new Request(`${location.origin}/api/v1/notes`, {
        body: "payload",
        method: "POST",
      }),
    );
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    expect((await answer).status).toBe(200);
    expect(bodies).toEqual(["payload"]);
  });

  it("does not intercept a cross-origin URL that contains /api/v1/", async () => {
    stubFetch({ "GET /api/v1/people": ended });
    const { loadDialog } = install();
    const response = await fetch("https://elsewhere.example/api/v1/people");
    expect(response.status).toBe(401);
    expect(loadDialog).not.toHaveBeenCalled();
    expect(sessionDialog.getState().phase).toBe("closed");
  });

  it("stays quiet for background reads after a cancel, and asks again for a write", async () => {
    stubFetch({
      "GET /api/v1/notifications": [ended, ended],
      "POST /api/v1/notes": [ended, () => jsonResponse({ ok: true })],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    const { loadDialog } = install();
    const first = fetch("/api/v1/notifications");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    sessionDialog.cancel();
    expect((await first).status).toBe(401);
    // The poll's next read is answered without reopening the dialog.
    expect((await fetch("/api/v1/notifications")).status).toBe(401);
    expect(loadDialog).toHaveBeenCalledTimes(1);
    expect(sessionDialog.getState().phase).toBe("closed");
    // A member's own save asks again.
    const save = fetch("/api/v1/notes", { body: "{}", method: "POST" });
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    expect(loadDialog).toHaveBeenCalledTimes(2);
    await sessionDialog.submitCredentials(credentials);
    expect((await save).status).toBe(200);
  });

  it("asks for a read again once the member has signed in after a cancel", async () => {
    stubFetch({
      "GET /api/v1/tasks": [ended, ended, () => jsonResponse({ ok: true })],
      "POST /api/v1/notes": [ended, () => jsonResponse({ ok: true })],
      "POST /api/v1/sessions": authenticated,
      "GET /api/v1/session": () => session(),
    });
    const { loadDialog } = install();
    const first = fetch("/api/v1/tasks");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    sessionDialog.cancel();
    await first;
    const save = fetch("/api/v1/notes", { body: "{}", method: "POST" });
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    await save;
    const read = fetch("/api/v1/tasks");
    await vi.waitFor(() => expect(loadDialog).toHaveBeenCalledTimes(3));
    await sessionDialog.submitCredentials(credentials).catch(() => undefined);
    expect((await read).status).toBe(200);
  });

  it("rejects a request that aborts while the dialog is open, without closing the dialog", async () => {
    stubFetch({ "GET /api/v1/people": ended });
    install();
    const controller = new AbortController();
    const answer = fetch("/api/v1/people", { signal: controller.signal });
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    const reason = new DOMException("Gone", "AbortError");
    controller.abort(reason);
    await expect(answer).rejects.toBe(reason);
    expect(sessionDialog.getState().phase).toBe("credentials");
  });
  it("signs back in kept on this device, as the sign-in form does by default", async () => {
    // REL-136: the in-place sign-in keeps the device signed in, through the
    // second factor as well.
    const bodies: unknown[] = [];
    const record = (answer: () => Response) => async (request: Request) => {
      bodies.push(await request.json());
      return answer();
    };
    stubFetch({
      "GET /api/v1/people": [ended, () => jsonResponse({ ok: true })],
      "POST /api/v1/sessions": record(() =>
        jsonResponse({ next: "/auth/mfa", status: "mfa-required" })
      ),
      "POST /api/v1/mfa-challenges": record(authenticated),
      "GET /api/v1/session": () => session(),
    });
    const { uninstall } = install();
    const answer = fetch("/api/v1/people");
    await vi.waitFor(() =>
      expect(sessionDialog.getState().phase).toBe("credentials")
    );
    await sessionDialog.submitCredentials(credentials);
    await sessionDialog.submitMfa("123456");
    expect((await answer).status).toBe(200);
    expect(bodies).toEqual([
      expect.objectContaining({ remember: true }),
      expect.objectContaining({ remember: true }),
    ]);
    uninstall();
  });
});
