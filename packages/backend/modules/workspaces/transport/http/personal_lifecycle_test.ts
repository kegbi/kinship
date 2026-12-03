import { Hono } from "hono";
import {
  createPersonalLifecycleRoutes,
  type PersonalLifecycleHttpServices,
} from "./personal_lifecycle.ts";
import { assert, assertStatus } from "../../../../testing/assert.ts";
import { TEST_SESSION } from "../../../../testing/fixtures.ts";

function fixture(overrides: {
  readonly deleteResult?: unknown;
  readonly leaveResult?: unknown;
  readonly previewResult?: unknown;
  /** Whether the session is inside the three-hour grace (default: it is). */
  readonly recentlyAuthenticated?: boolean;
  readonly resolved?: boolean;
  /** Fills with each lifecycle input, and counts session rotations. */
  readonly spy?: { inputs: unknown[]; rotations: number };
} = {}) {
  const lifecycle = {
    deleteIdentity: (_actor: unknown, input: unknown) => {
      overrides.spy?.inputs.push(input);
      return Promise.resolve(
        overrides.deleteResult ?? {
          status: "deleted",
        },
      );
    },
    leaveWorkspace: (_actor: unknown, input: unknown) => {
      overrides.spy?.inputs.push(input);
      return Promise.resolve(
        overrides.leaveResult ?? {
          nextWorkspaceId: "00000000-0000-4000-8000-000000000102",
          signedOut: false,
          status: "left",
        },
      );
    },
    preview: () =>
      Promise.resolve(
        overrides.previewResult ?? {
          activeSessionCount: 2,
          blockingWorkspaces: [],
          deleteConfirmation: "DELETE owner@example.test",
          leaveConfirmation: "LEAVE Family",
          memberships: [{
            finalOwner: false,
            memberId: "00000000-0000-4000-8000-000000000011",
            role: "owner",
            status: "active",
            workspaceId: "00000000-0000-4000-8000-000000000101",
            workspaceName: "Family",
          }],
          retainedLegalRecords: true,
          status: "ready",
        },
      ),
  };
  const services = {
    browserSecurity: {
      origin: "https://app.kinship.test",
      secureCookie: true,
    },
    personalLifecycle: lifecycle,
    protectedSessions: {
      resolve: () =>
        Promise.resolve(
          overrides.resolved === false ? undefined : {
            memberId: "00000000-0000-4000-8000-000000000011",
            role: "owner",
            session: {
              ...TEST_SESSION,
              recentlyAuthenticated: overrides.recentlyAuthenticated ?? true,
            },
            userId: "00000000-0000-4000-8000-000000000001",
            workspaceId: "00000000-0000-4000-8000-000000000101",
            workspaceName: "Family",
          },
        ),
      rotateSession: () => {
        if (overrides.spy) overrides.spy.rotations += 1;
        return Promise.resolve({
          expiresAt: new Date(Date.now() + 12 * 3_600_000),
          sessionToken: "rotated-token",
        });
      },
    },
  } as unknown as PersonalLifecycleHttpServices;
  const app = new Hono();
  app.route("/", createPersonalLifecycleRoutes(services));
  return app;
}

const headers = {
  "content-type": "application/json",
  Cookie: "__Host-kinship_session=session-token",
  Origin: "https://app.kinship.test",
  "X-Workspace-Id": "00000000-0000-4000-8000-000000000101",
};

Deno.test("AUTH-005 preview returns private current impact", async () => {
  const response = await fixture().request(
    "/api/v1/settings/personal-lifecycle",
    { headers },
  );
  const body = await response.json();
  assertStatus(response, 200, "preview status");
  assert(
    response.headers.get("Cache-Control") === "private, no-store",
    "private cache",
  );
  assert(
    body.confirmations.leaveWorkspace === "LEAVE Family",
    "leave confirmation",
  );
  assert(body.memberships[0].workspace.name === "Family", "membership impact");
  assert(body.retainedLegalRecords === true, "legal retention marker");
});

Deno.test("AUTH-005 leave returns next workspace without clearing a valid session", async () => {
  const response = await fixture().request(
    "/api/v1/settings/personal-lifecycle/leave",
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        confirmation: "LEAVE Family",
        password: "correct",
      }),
    },
  );
  const body = await response.json();
  assertStatus(response, 200, "leave status");
  assert(body.next === "/app", "next route");
  assert(body.nextWorkspaceId.endsWith("102"), "next workspace");
  assert(response.headers.get("Set-Cookie") === null, "session remains active");
});

/** Posts to a lifecycle write with whatever body the caller names. */
function write(
  app: ReturnType<typeof fixture>,
  path: string,
  method: "DELETE" | "POST",
  body: Record<string, unknown>,
) {
  return app.request(path, {
    body: JSON.stringify(body),
    headers,
    method,
  });
}
const LEAVE = "/api/v1/settings/personal-lifecycle/leave";
const DELETE = "/api/v1/settings/personal-lifecycle";

Deno.test("[REL-137] each account lifecycle write tells its use case whether the session has just authenticated", async () => {
  for (const recentlyAuthenticated of [true, false]) {
    const spy = { inputs: [] as unknown[], rotations: 0 };
    const app = fixture({ recentlyAuthenticated, spy });
    await write(app, LEAVE, "POST", {
      confirmation: "LEAVE Family",
      ...(recentlyAuthenticated ? {} : { password: "correct" }),
    });
    await write(app, DELETE, "DELETE", {
      confirmation: "DELETE owner@example.test",
      ...(recentlyAuthenticated ? {} : { password: "correct" }),
    });
    assert(
      spy.inputs.length === 2 &&
        spy.inputs.every((input) =>
          (input as { recentlyAuthenticated?: boolean })
            .recentlyAuthenticated === recentlyAuthenticated
        ),
      `the flag follows the session (${recentlyAuthenticated}): ${
        JSON.stringify(spy.inputs)
      }`,
    );
  }
});

Deno.test("[REL-137] a password-verified leave that keeps the session rotates it", async () => {
  const spy = { inputs: [] as unknown[], rotations: 0 };
  const stale = await write(
    fixture({ recentlyAuthenticated: false, spy }),
    LEAVE,
    "POST",
    { confirmation: "LEAVE Family", password: "correct" },
  );
  assertStatus(stale, 200, "the leave succeeds");
  assert(spy.rotations === 1, "the session is rotated once");
  assert(
    (stale.headers.getSetCookie()[0] ?? "").startsWith(
      "__Host-kinship_session=rotated-token;",
    ),
    "and the browser holds the new one",
  );

  const recentSpy = { inputs: [] as unknown[], rotations: 0 };
  const recent = await write(
    fixture({ recentlyAuthenticated: true, spy: recentSpy }),
    LEAVE,
    "POST",
    { confirmation: "LEAVE Family" },
  );
  assertStatus(recent, 200);
  assert(recentSpy.rotations === 0, "inside the grace nothing rotates");
  assert(recent.headers.get("Set-Cookie") === null, "and no cookie moves");

  const endedSpy = { inputs: [] as unknown[], rotations: 0 };
  const ended = await write(
    fixture({
      leaveResult: { signedOut: true, status: "left" },
      recentlyAuthenticated: false,
      spy: endedSpy,
    }),
    LEAVE,
    "POST",
    { confirmation: "LEAVE Family", password: "correct" },
  );
  assert(endedSpy.rotations === 0, "a leave that signs out rotates nothing");
  assert(
    ended.headers.get("Set-Cookie")?.includes("Max-Age=0") === true,
    "it clears the cookie instead",
  );
});

Deno.test("[REL-137] a stale session without a password is asked for one, not told it expired", async () => {
  const app = fixture({
    deleteResult: { status: "reauthentication-required" },
    leaveResult: { status: "reauthentication-required" },
    recentlyAuthenticated: false,
  });
  for (
    const [path, method, confirmation] of [
      [LEAVE, "POST", "LEAVE Family"],
      [DELETE, "DELETE", "DELETE owner@example.test"],
    ] as const
  ) {
    const response = await write(app, path, method, { confirmation });
    assertStatus(response, 403, `${method} asks for a password`);
    const body = await response.json() as { readonly code: string };
    assert(
      body.code === "reauthentication_required",
      "with the stable problem type",
    );
  }
});

Deno.test("AUTH-005 last membership leave and identity deletion expire the session cookie", async () => {
  const leave = await fixture({
    leaveResult: { signedOut: true, status: "left" },
  }).request("/api/v1/settings/personal-lifecycle/leave", {
    method: "POST",
    headers,
    body: JSON.stringify({ confirmation: "LEAVE Family", password: "correct" }),
  });
  assertStatus(leave, 200, "signed-out leave status");
  assert(
    leave.headers.get("Set-Cookie")?.includes("Max-Age=0"),
    "leave cookie expiry",
  );

  const deletion = await fixture().request(
    "/api/v1/settings/personal-lifecycle",
    {
      method: "DELETE",
      headers,
      body: JSON.stringify({
        confirmation: "DELETE owner@example.test",
        password: "correct password",
      }),
    },
  );
  const body = await deletion.json();
  assert(
    deletion.status === 200 && body.next === "/auth/sign-in",
    "deletion redirect",
  );
  assert(
    deletion.headers.get("Set-Cookie")?.includes("Secure"),
    "secure cookie expiry",
  );
});

Deno.test("AUTH-005 rejects missing session, origin, and malformed confirmation", async () => {
  const app = fixture();
  const unauthenticated = await app.request(
    "/api/v1/settings/personal-lifecycle",
  );
  assertStatus(unauthenticated, 401, "missing session");
  const crossOrigin = await app.request(
    "/api/v1/settings/personal-lifecycle/leave",
    {
      method: "POST",
      headers: { ...headers, Origin: "https://evil.example" },
      body: JSON.stringify({ confirmation: "LEAVE Family" }),
    },
  );
  assertStatus(crossOrigin, 403, "cross origin");
  const invalid = await app.request(
    "/api/v1/settings/personal-lifecycle/leave",
    { method: "POST", headers, body: "{}" },
  );
  assertStatus(invalid, 400, "invalid confirmation");
});

Deno.test("AUTH-005 maps reauthentication and final-owner safeguards", async () => {
  const leaveReauth = await fixture({
    leaveResult: { status: "reauthentication-required" },
  }).request("/api/v1/settings/personal-lifecycle/leave", {
    method: "POST",
    headers,
    body: JSON.stringify({ confirmation: "LEAVE Family", password: "wrong" }),
  });
  assertStatus(leaveReauth, 403, "leave reauth status");

  const reauth = await fixture({
    deleteResult: { status: "reauthentication-required" },
  }).request("/api/v1/settings/personal-lifecycle", {
    method: "DELETE",
    headers,
    body: JSON.stringify({
      confirmation: "DELETE owner@example.test",
      password: "wrong",
    }),
  });
  assertStatus(reauth, 403, "reauth status");

  const finalOwner = await fixture({
    leaveResult: {
      blockingWorkspaces: [{
        id: "00000000-0000-4000-8000-000000000101",
        name: "Family",
      }],
      status: "final-owner",
    },
  }).request("/api/v1/settings/personal-lifecycle/leave", {
    method: "POST",
    headers,
    body: JSON.stringify({ confirmation: "LEAVE Family", password: "correct" }),
  });
  const problem = await finalOwner.json();
  assertStatus(finalOwner, 409, "final owner status");
  assert(problem.blockingWorkspaces[0].name === "Family", "blocking workspace");
  assert(problem.detail.includes("Transfer ownership"), "truthful alternative");
});

Deno.test("AUTH-005 exposes retryable bounded step-up rate limits", async () => {
  const limited = await fixture({
    leaveResult: { retryAfterSeconds: 47, status: "rate-limited" },
  }).request("/api/v1/settings/personal-lifecycle/leave", {
    method: "POST",
    headers: { ...headers, "X-Kinship-Client-Address": "203.0.113.8" },
    body: JSON.stringify({ confirmation: "LEAVE Family", password: "wrong" }),
  });
  const problem = await limited.json();
  assertStatus(limited, 429, "rate-limit status");
  assert(limited.headers.get("Retry-After") === "47", "retry interval");
  assert(problem.code === "authentication_rate_limited", "bounded policy code");
});

Deno.test("[GAP-020] every account-lifecycle route needs a session and a body", async () => {
  const anonymous = fixture({ resolved: false });
  const body = JSON.stringify({
    confirmation: "LEAVE Family",
    password: "correct",
  });
  const routes = [
    {
      body: undefined,
      method: "GET",
      path: "/api/v1/settings/personal-lifecycle",
    },
    {
      body,
      method: "POST",
      path: "/api/v1/settings/personal-lifecycle/leave",
    },
    { body, method: "DELETE", path: "/api/v1/settings/personal-lifecycle" },
  ];

  for (const route of routes) {
    const response = await anonymous.request(route.path, {
      ...(route.body ? { body: route.body } : {}),
      headers,
      method: route.method,
    });
    assertStatus(
      response,
      401,
      `${route.method} ${route.path} needs a session`,
    );
  }

  const malformed = await fixture().request(
    "/api/v1/settings/personal-lifecycle",
    { body: JSON.stringify({ confirmation: "" }), headers, method: "DELETE" },
  );
  const outage = await fixture({ previewResult: { status: "unavailable" } })
    .request("/api/v1/settings/personal-lifecycle", { headers });

  assertStatus(malformed, 400, "a deletion without a password is refused");
  assertStatus(outage, 503, "a preview that cannot be revalidated says so");
});
