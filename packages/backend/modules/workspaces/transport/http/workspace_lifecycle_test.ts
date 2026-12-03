import { Hono } from "hono";
import {
  createWorkspaceLifecycleRoutes,
  type WorkspaceLifecycleHttpServices,
} from "./workspace_lifecycle.ts";
import { assert, assertStatus } from "../../../../testing/assert.ts";
import { TEST_SESSION } from "../../../../testing/fixtures.ts";

const impactToken = "a".repeat(64);
const headers = {
  "content-type": "application/json",
  Cookie: "__Host-kinship_session=session-token",
  Origin: "https://app.kinship.test",
  "X-Workspace-Id": "00000000-0000-4000-8000-000000000101",
};

function fixture(
  status: string = "ready",
  resolved = true,
  /** Fills with each lifecycle input; `false` puts the session past the grace. */
  spy: { inputs: unknown[]; recentlyAuthenticated?: boolean } = {
    inputs: [],
  },
) {
  const lifecycle = {
    deleteWorkspace: (_actor: unknown, input: unknown) => {
      spy.inputs.push(input);
      return Promise.resolve(
        status === "ready"
          ? {
            cleanupStatus: "pending",
            status: "deleted",
          }
          : status === "rate-limited"
          ? { retryAfterSeconds: 17, status }
          : { status },
      );
    },
    preview: () =>
      Promise.resolve(
        status === "ready"
          ? {
            activeSessionCount: 2,
            counts: {
              activities: 3,
              auditEvents: 0,
              calls: 0,
              debts: 0,
              exports: 1,
              files: 2,
              gifts: 0,
              imports: 1,
              integrations: 0,
              journalPosts: 4,
              lifeEvents: 0,
              members: 2,
              messages: 0,
              notes: 0,
              operations: 0,
              people: 5,
              relationships: 0,
              reminders: 6,
              tasks: 7,
            },
            deleteConfirmation: "DELETE Family",
            impactToken,
            resetConfirmation: "RESET Family",
            status: "ready",
            workspaceName: "Family",
          }
          : status === "rate-limited"
          ? { retryAfterSeconds: 17, status }
          : { status },
      ),
    reconcilePendingCleanup: () =>
      Promise.resolve({ completed: 0, inspected: 0 }),
    resetWorkspace: (_actor: unknown, input: unknown) => {
      spy.inputs.push(input);
      return Promise.resolve(
        status === "ready"
          ? {
            cleanupStatus: "complete",
            status: "reset",
          }
          : { status },
      );
    },
  };
  const app = new Hono();
  app.route(
    "/",
    createWorkspaceLifecycleRoutes({
      browserSecurity: {
        origin: "https://app.kinship.test",
        secureCookie: true,
      },
      protectedSessions: {
        resolve: () =>
          Promise.resolve(
            resolved
              ? {
                memberId: "00000000-0000-4000-8000-000000000011",
                role: "owner",
                session: {
                  ...TEST_SESSION,
                  recentlyAuthenticated: spy.recentlyAuthenticated ?? true,
                },
                userId: "00000000-0000-4000-8000-000000000001",
                workspaceId: "00000000-0000-4000-8000-000000000101",
                workspaceName: "Family",
              }
              : undefined,
          ),
      },
      workspaceLifecycle: lifecycle,
    } as unknown as WorkspaceLifecycleHttpServices),
  );
  return app;
}

Deno.test("[REL-137] each danger-zone write tells its use case whether the session has just authenticated", async () => {
  for (const recentlyAuthenticated of [true, false]) {
    const spy = { inputs: [] as unknown[], recentlyAuthenticated };
    const app = fixture("ready", true, spy);
    for (const [method, confirmation] of [["POST", "RESET Family"]] as const) {
      await app.request("/api/v1/settings/workspace-lifecycle/reset", {
        body: JSON.stringify({
          confirmation,
          impactToken,
          ...(recentlyAuthenticated ? {} : { password: "correct" }),
        }),
        headers,
        method,
      });
    }
    await app.request("/api/v1/settings/workspace-lifecycle", {
      body: JSON.stringify({
        confirmation: "DELETE Family",
        impactToken,
        ...(recentlyAuthenticated ? {} : { password: "correct" }),
      }),
      headers,
      method: "DELETE",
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
    assert(
      spy.inputs.every((input) =>
        recentlyAuthenticated
          ? !("password" in (input as object))
          : (input as { password?: string }).password === "correct"
      ),
      "a password is passed on only when the request carried one",
    );
  }
});

Deno.test("[REL-137] a stale session without a password is asked for one, not told it expired", async () => {
  const app = fixture("reauthentication-required", true, {
    inputs: [],
    recentlyAuthenticated: false,
  });
  for (
    const [path, method, confirmation] of [
      ["/api/v1/settings/workspace-lifecycle/reset", "POST", "RESET Family"],
      ["/api/v1/settings/workspace-lifecycle", "DELETE", "DELETE Family"],
    ] as const
  ) {
    const response = await app.request(path, {
      body: JSON.stringify({ confirmation, impactToken }),
      headers,
      method,
    });
    assertStatus(response, 403, `${method} asks for a password`);
    const body = await response.json() as { readonly code: string };
    assert(body.code === "reauthentication_required", "stable problem type");
  }
});

Deno.test("WORKSPACE-002 API exposes private impact and destructive session effects", async () => {
  const app = fixture();
  const preview = await app.request("/api/v1/settings/workspace-lifecycle", {
    headers,
  });
  const body = await preview.json();
  assertStatus(preview, 200, "preview should succeed");
  assert(
    preview.headers.get("Cache-Control") === "private, no-store",
    "preview must not cache",
  );
  assert(
    body.counts.people === 5 && body.impactToken === impactToken,
    "current impact returned",
  );

  const deleted = await app.request("/api/v1/settings/workspace-lifecycle", {
    body: JSON.stringify({
      confirmation: "DELETE Family",
      impactToken,
      password: "valid",
    }),
    headers,
    method: "DELETE",
  });
  const result = await deleted.json();
  assert(
    deleted.status === 200 && result.cleanupStatus === "pending",
    "cleanup remains explicit",
  );
  assert(
    deleted.headers.get("Set-Cookie")?.includes("Max-Age=0"),
    "affected session is cleared",
  );
});

Deno.test("WORKSPACE-002 API rejects stale impact and unsafe requests", async () => {
  const stale = await fixture("stale-impact").request(
    "/api/v1/settings/workspace-lifecycle",
    {
      body: JSON.stringify({
        confirmation: "DELETE Family",
        impactToken,
        password: "valid",
      }),
      headers,
      method: "DELETE",
    },
  );
  assertStatus(stale, 409, "stale preview should conflict");
  const invalid = await fixture().request(
    "/api/v1/settings/workspace-lifecycle/reset",
    {
      body: "{}",
      headers,
      method: "POST",
    },
  );
  assertStatus(invalid, 400, "malformed mutation rejected");
  const origin = await fixture().request(
    "/api/v1/settings/workspace-lifecycle/reset",
    {
      body: JSON.stringify({
        confirmation: "RESET Family",
        impactToken,
        password: "valid",
      }),
      headers: { ...headers, Origin: "https://evil.example" },
      method: "POST",
    },
  );
  assertStatus(origin, 403, "cross-origin mutation rejected");
});

Deno.test("WORKSPACE-002 API maps lifecycle authorization and revalidation failures", async () => {
  for (
    const [status, expected] of [
      ["forbidden", 403],
      ["reauthentication-required", 403],
      ["confirmation-invalid", 400],
      ["unavailable", 503],
    ] as const
  ) {
    const response = await fixture(status).request(
      "/api/v1/settings/workspace-lifecycle",
      { headers },
    );
    assert(
      response.status === expected,
      `${status} preview mapped to ${response.status}`,
    );
  }

  const anonymous = await fixture().request(
    "/api/v1/settings/workspace-lifecycle",
  );
  assertStatus(anonymous, 401, "anonymous preview allowed");

  const reset = await fixture().request(
    "/api/v1/settings/workspace-lifecycle/reset",
    {
      body: JSON.stringify({
        confirmation: "RESET Family",
        impactToken,
        password: "valid",
      }),
      headers,
      method: "POST",
    },
  );
  const result = await reset.json();
  assert(
    reset.status === 200 && result.cleanupStatus === "complete",
    "reset result lost cleanup status",
  );

  const limited = await fixture("rate-limited").request(
    "/api/v1/settings/workspace-lifecycle",
    {
      body: JSON.stringify({
        confirmation: "DELETE Family",
        impactToken,
        password: "wrong",
      }),
      headers,
      method: "DELETE",
    },
  );
  assertStatus(limited, 429, "destructive password guessing is unbounded");
  assert(limited.headers.get("Retry-After") === "17", "retry delay is missing");
});

Deno.test("[GAP-020] every danger-zone route needs a session", async () => {
  const anonymous = fixture("ready", false);
  const body = JSON.stringify({
    confirmation: "DELETE Family",
    impactToken,
    password: "correct",
  });
  const routes = [
    {
      body: undefined,
      method: "GET",
      path: "/api/v1/settings/workspace-lifecycle",
    },
    {
      body,
      method: "POST",
      path: "/api/v1/settings/workspace-lifecycle/reset",
    },
    { body, method: "DELETE", path: "/api/v1/settings/workspace-lifecycle" },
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
});
