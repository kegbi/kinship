import {
  type AuthenticationHttpServices,
  createAuthenticationRoutes,
} from "./authentication.ts";
import { assert, assertStatus } from "../../../../testing/assert.ts";
import { sessionContext } from "../../../../../contracts/schemas/authentication.ts";

function services(
  signOut: (token: string) => Promise<boolean>,
): AuthenticationHttpServices {
  return {
    browserSecurity: { origin: "http://localhost", secureCookie: false },
    passwordRecovery: {
      request: () => Promise.resolve({ delivery: "not-applicable" }),
      reset: () => Promise.resolve("invalid"),
    },
    protectedSessions: {
      completeMfa: () => Promise.resolve({ status: "challenge-expired" }),
      establishVerifiedEntry: () =>
        Promise.resolve({ status: "membership-inactive" }),
      reauthenticate: () => Promise.resolve({ status: "invalid" }),
      resolve: () => Promise.resolve(undefined),
      rotateSession: () => Promise.resolve(undefined),
      signIn: () => Promise.resolve({ status: "invalid-credentials" }),
      signOut,
    },
  };
}

Deno.test("recovery dependency failure is retryable and never reported accepted", async () => {
  const base = services(() => Promise.resolve(true));
  const app = createAuthenticationRoutes({
    ...base,
    passwordRecovery: {
      ...base.passwordRecovery,
      request: () => Promise.reject(new Error("private database detail")),
    },
  });
  const response = await app.request(
    "http://localhost/api/v1/password-reset-requests",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost",
      },
      body: JSON.stringify({ email: "owner@example.test" }),
    },
  );
  assertStatus(response, 503, "failed durable request is not accepted");
  const body = await response.json() as { code?: string };
  assert(
    body.code === "password_recovery_unavailable",
    "recovery outage has a stable safe problem",
  );
});

Deno.test("provider delivery failure keeps the public recovery response non-enumerating", async () => {
  const base = services(() => Promise.resolve(true));
  const app = createAuthenticationRoutes({
    ...base,
    passwordRecovery: {
      ...base.passwordRecovery,
      request: () => Promise.resolve({ delivery: "failed" }),
    },
  });
  const response = await app.request(
    "http://localhost/api/v1/password-reset-requests",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost",
      },
      body: JSON.stringify({ email: "owner@example.test" }),
    },
  );
  assertStatus(response, 202, "provider failure remains non-enumerating");
  assert(
    JSON.stringify(await response.json()) ===
      JSON.stringify({ status: "accepted" }),
    "provider failure returns only the generic public response",
  );
});

Deno.test("sign-out reports revocation failure without discarding the session cookie", async () => {
  const app = createAuthenticationRoutes(
    services(() => Promise.reject(new Error("private database detail"))),
  );
  const response = await app.request("http://localhost/api/v1/sign-out", {
    method: "POST",
    headers: {
      cookie: "kinship_session=secret-token",
      origin: "http://localhost",
    },
  });
  assertStatus(response, 503, "failed revocation must not report sign-out");
  assert(
    response.headers.get("set-cookie") === null,
    "failed revocation keeps the cookie so the person can retry",
  );
  const body = await response.json() as { code?: string; detail?: string };
  assert(body.code === "sign_out_unavailable", "failure uses a stable code");
  assert(
    !JSON.stringify(body).includes("private database detail"),
    "failure does not expose adapter details",
  );
});

Deno.test("[AUD-K4] sign-out of a session that is already over answers 200 and clears the cookie", async () => {
  const revoked: string[] = [];
  const app = createAuthenticationRoutes(services((token) => {
    revoked.push(token);
    return Promise.resolve(false);
  }));
  const signOut = (cookie: string) =>
    app.request("http://localhost/api/v1/sign-out", {
      method: "POST",
      headers: { cookie, origin: "http://localhost" },
    });

  for (
    const cookie of [
      "kinship_session=stale-token",
      "kinship_session=a; kinship_session=b",
    ]
  ) {
    const response = await signOut(cookie);
    assertStatus(response, 200, "a stale or ambiguous cookie still signs out");
    assert(
      response.headers.get("set-cookie") ===
        "kinship_session=; HttpOnly; SameSite=Strict; Max-Age=0; Path=/",
      "and the cookie is cleared",
    );
  }
  assert(
    revoked.join(",") === "stale-token",
    "only an unambiguous token is revoked",
  );
});

Deno.test("[AUD-K4] over HTTPS sign-out revokes and clears __Host-kinship_session", async () => {
  const revoked: string[] = [];
  const app = createAuthenticationRoutes({
    ...services((token) => {
      revoked.push(token);
      return Promise.resolve(true);
    }),
    browserSecurity: { origin: "https://app.test", secureCookie: true },
  });
  const response = await app.request("http://localhost/api/v1/sign-out", {
    method: "POST",
    headers: {
      cookie: "kinship_session=tossed; __Host-kinship_session=live",
      origin: "https://app.test",
    },
  });

  assertStatus(response, 200);
  assert(revoked.join(",") === "live", "the prefixed session is revoked");
  assert(
    response.headers.get("set-cookie") ===
      "__Host-kinship_session=; HttpOnly; SameSite=Strict; Secure; Max-Age=0; Path=/",
    "and the prefixed cookie is cleared",
  );
});

Deno.test("rate-limit completion and required-work failure map to their exact public statuses", async () => {
  const base = services(() => Promise.resolve(true));
  for (
    const scenario of [
      {
        expectedCode: "authentication_rate_limited",
        expectedStatus: 429,
        signIn: () =>
          Promise.resolve({
            retryAfterSeconds: 37,
            status: "rate-limited" as const,
          }),
      },
      {
        expectedCode: "authentication_unavailable",
        expectedStatus: 503,
        signIn: () => Promise.reject(new Error("private audit failure")),
      },
    ] as const
  ) {
    const app = createAuthenticationRoutes({
      ...base,
      protectedSessions: {
        ...base.protectedSessions,
        signIn: scenario.signIn,
      },
    });
    const response = await app.request(
      "http://localhost/api/v1/sessions",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost",
        },
        body: JSON.stringify({
          email: "owner@example.test",
          password: "correct horse battery staple",
        }),
      },
    );
    assert(
      response.status === scenario.expectedStatus,
      `expected public ${scenario.expectedStatus}, received ${response.status}`,
    );
    const body = await response.json() as { readonly code?: string };
    assert(
      body.code === scenario.expectedCode,
      `expected ${scenario.expectedCode}, received ${body.code}`,
    );
    if (scenario.expectedStatus === 429) {
      assert(
        response.headers.get("retry-after") === "37",
        "completed rate-limit response preserves its retry interval",
      );
    }
  }
});

/** A remembered session, as the coordinator resolves one. */
const remembered = {
  createdAt: new Date("2026-12-01T08:00:00.000Z"),
  expiresAt: new Date("2026-12-15T08:00:00.000Z"),
  recentlyAuthenticated: false,
  recentlyAuthenticatedUntil: new Date("2026-12-01T11:00:00.000Z"),
  remembered: true,
  renewed: false,
};

Deno.test("[REL-136] the session bootstrap says when the session ends and whether it was remembered", async () => {
  const base = services(() => Promise.resolve(true));
  const app = createAuthenticationRoutes({
    ...base,
    protectedSessions: {
      ...base.protectedSessions,
      resolve: () =>
        Promise.resolve({
          accessibleWorkspaces: [],
          memberId: "00000000-0000-4000-8000-000000000002",
          role: "owner" as const,
          session: remembered,
          userId: "00000000-0000-4000-8000-000000000001",
          workspaceId: "00000000-0000-4000-8000-000000000003",
          workspaceName: "Ada's circle",
        }),
    },
  });
  const response = await app.request("http://localhost/api/v1/session", {
    headers: { cookie: "kinship_session=active-session-token" },
  });
  const body = await response.json() as {
    readonly session?: {
      readonly expiresAt?: string;
      readonly recentlyAuthenticatedUntil?: string;
      readonly remembered?: boolean;
    };
  };
  assertStatus(response, 200, "the session resolves");
  assert(
    body.session?.expiresAt === "2026-12-15T08:00:00.000Z" &&
      body.session.remembered === true,
    `the bootstrap carries the session lifetime: ${JSON.stringify(body)}`,
  );
  assert(
    body.session?.recentlyAuthenticatedUntil === "2026-12-01T11:00:00.000Z",
    `[REL-137] and when the session stops counting as just authenticated: ${
      JSON.stringify(body)
    }`,
  );
});

Deno.test("[REL-136] sign-in and the second factor hand `remember` to the coordinator", async () => {
  const base = services(() => Promise.resolve(true));
  const seen: (boolean | undefined)[] = [];
  const app = createAuthenticationRoutes({
    ...base,
    protectedSessions: {
      ...base.protectedSessions,
      completeMfa: (command) => {
        seen.push(command.remember);
        return Promise.resolve({ status: "challenge-expired" });
      },
      signIn: (command) => {
        seen.push(command.remember);
        return Promise.resolve({ status: "invalid-credentials" });
      },
    },
  });
  const post = (path: string, body: Record<string, unknown>, cookie = "") =>
    app.request(`http://localhost${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  const credentials = {
    email: "owner@example.test",
    password: "correct horse battery staple",
  };
  await post("/api/v1/sessions", { ...credentials, remember: true });
  await post("/api/v1/sessions", { ...credentials, remember: false });
  await post("/api/v1/sessions", credentials);
  await post(
    "/api/v1/mfa-challenges",
    { factor: "123456", remember: true },
    "kinship_mfa=id.secret",
  );
  await post(
    "/api/v1/mfa-challenges",
    { factor: "123456" },
    "kinship_mfa=id.secret",
  );
  assert(
    JSON.stringify(seen) ===
      JSON.stringify([true, false, undefined, true, undefined]),
    `remember reaches the coordinator as sent: ${JSON.stringify(seen)}`,
  );
});

Deno.test("session context exposes the active workspace and accessible switcher choices", async () => {
  const base = services(() => Promise.resolve(true));
  const workspace = {
    id: "00000000-0000-4000-8000-000000000003",
    name: "Ada's circle",
  };
  const second = {
    id: "00000000-0000-4000-8000-000000000005",
    name: "Community circle",
  };
  const resolvedSession = {
    accessibleWorkspaces: [
      {
        memberId: "00000000-0000-4000-8000-000000000002",
        role: "owner" as const,
        userId: "00000000-0000-4000-8000-000000000001",
        workspaceId: workspace.id,
        workspaceName: workspace.name,
      },
      {
        memberId: "00000000-0000-4000-8000-000000000004",
        role: "member" as const,
        userId: "00000000-0000-4000-8000-000000000001",
        workspaceId: second.id,
        workspaceName: second.name,
      },
    ],
    memberId: "00000000-0000-4000-8000-000000000002",
    role: "owner" as const,
    userId: "00000000-0000-4000-8000-000000000001",
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    session: remembered,
  };
  const app = createAuthenticationRoutes({
    ...base,
    legal: {
      requirements: () =>
        Promise.resolve({
          documents: [{
            content: "Exact terms",
            documentType: "terms",
            id: "00000000-0000-4000-8000-000000000101",
            version: "2026-08",
          }],
          status: "ready",
        }),
    },
    memberUiState: {
      read: () => Promise.reject(new Error("the session reads once")),
      readSession: (actor) => {
        assert(
          actor.memberId === resolvedSession.memberId &&
            actor.workspaceId === resolvedSession.workspaceId,
          "session preference read receives the resolved actor",
        );
        return Promise.resolve({
          status: "ready",
          uiState: { personWorkspaceView: "things" },
        });
      },
      save: () => Promise.resolve({ status: "forbidden" }),
    },
    protectedSessions: {
      ...base.protectedSessions,
      resolve: () => Promise.resolve(resolvedSession),
    },
  });

  const response = await app.request("http://localhost/api/v1/session", {
    headers: { cookie: "kinship_session=active-session-token" },
  });
  const body = await response.json() as {
    readonly requiredLegalDocuments?: readonly { readonly id?: string }[];
    readonly uiState?: { readonly personWorkspaceView?: string };
    readonly workspace?: { readonly id?: string };
    readonly workspaces?: readonly { readonly id?: string }[];
  };
  assertStatus(response, 200, "active session resolves");
  assert(
    body.uiState?.personWorkspaceView === "things",
    "session refresh omitted ready member UI state",
  );
  assert(
    body.requiredLegalDocuments?.[0]?.id ===
      "00000000-0000-4000-8000-000000000101",
    "session refresh omitted the required legal interruption",
  );
  assert(body.workspace?.id === workspace.id, "active workspace is explicit");
  assert(
    body.workspaces?.map((item) => item.id).join(",") ===
      `${workspace.id},${second.id}`,
    "accessible workspace choices are ordered and explicit",
  );

  const withoutService = createAuthenticationRoutes({
    ...base,
    protectedSessions: {
      ...base.protectedSessions,
      resolve: () => Promise.resolve(resolvedSession),
    },
  });
  const withoutResponse = await withoutService.request(
    "http://localhost/api/v1/session",
    { headers: { cookie: "kinship_session=active-session-token" } },
  );
  const withoutBody = await withoutResponse.json() as Record<string, unknown>;
  assert(
    withoutResponse.status === 200 && !("uiState" in withoutBody),
    "session without the optional preference service changed shape",
  );

  for (
    const read of [
      () => Promise.resolve({ status: "forbidden" as const }),
      () => Promise.reject(new Error("private database detail")),
    ]
  ) {
    const degraded = createAuthenticationRoutes({
      ...base,
      memberUiState: {
        read,
        readSession: read,
        save: () => Promise.resolve({ status: "forbidden" }),
      },
      protectedSessions: {
        ...base.protectedSessions,
        resolve: () => Promise.resolve(resolvedSession),
      },
    });
    const degradedResponse = await degraded.request(
      "http://localhost/api/v1/session",
      { headers: { cookie: "kinship_session=active-session-token" } },
    );
    const degradedBody = await degradedResponse.json() as Record<
      string,
      unknown
    >;
    assert(
      degradedResponse.status === 200 && !("uiState" in degradedBody),
      "non-ready preference state broke the resolved session",
    );
  }
});

Deno.test("AUD-F3 the session carries the member's own preferences from one read", async () => {
  const base = services(() => Promise.resolve(true));
  const workspace = {
    id: "00000000-0000-4000-8000-000000000003",
    name: "Ada's circle",
  };
  const resolvedSession = {
    accessibleWorkspaces: [{
      memberId: "00000000-0000-4000-8000-000000000002",
      role: "owner" as const,
      userId: "00000000-0000-4000-8000-000000000001",
      workspaceId: workspace.id,
      workspaceName: workspace.name,
    }],
    memberId: "00000000-0000-4000-8000-000000000002",
    role: "owner" as const,
    userId: "00000000-0000-4000-8000-000000000001",
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    session: remembered,
  };
  const preferences = {
    contactNameOrder: "family_given_nickname" as const,
    contactSortOrder: "family_name_asc" as const,
    effectiveTimezone: "Europe/Belgrade",
    fluidLayout: true,
    locale: "sr-Latn",
    measurementSystem: "metric" as const,
    reminderDelivery: "in_app" as const,
    temperatureScale: "celsius" as const,
    timezone: "Europe/Belgrade",
  };
  let reads = 0;
  const app = createAuthenticationRoutes({
    ...base,
    memberUiState: {
      read: () => Promise.reject(new Error("the session reads once")),
      readSession: (actor) => {
        reads += 1;
        assert(
          actor.memberId === resolvedSession.memberId &&
            actor.workspaceId === resolvedSession.workspaceId,
          "the session's own read receives the resolved actor",
        );
        return Promise.resolve({
          preferences,
          status: "ready",
          uiState: { theme: "dark" },
        });
      },
      save: () => Promise.resolve({ status: "forbidden" }),
    },
    protectedSessions: {
      ...base.protectedSessions,
      resolve: () => Promise.resolve(resolvedSession),
    },
  });

  const response = await app.request("http://localhost/api/v1/session", {
    headers: { cookie: "kinship_session=active-session-token" },
  });
  assertStatus(response, 200, "active session resolves");
  const body: unknown = await response.json();
  const parsed = sessionContext.safeParse(body);
  assert(
    parsed.success,
    `the session no longer matches its published contract: ${
      JSON.stringify(parsed.error?.issues)
    }`,
  );
  assert(
    JSON.stringify(Object.entries(parsed.data.preferences ?? {}).sort()) ===
        JSON.stringify(Object.entries(preferences).sort()) &&
      parsed.data.uiState?.theme === "dark",
    `the session omitted the member's preferences: ${JSON.stringify(body)}`,
  );
  assert(reads === 1, `the session read its member state ${reads} times`);

  // Preferences the read could not answer leave the session usable, as the
  // UI state already does: the islands fall back to their neutral defaults.
  for (
    const readSession of [
      () => Promise.resolve({ status: "forbidden" as const }),
      () => Promise.resolve({ status: "ready" as const, uiState: {} }),
      () => Promise.reject(new Error("private database detail")),
    ]
  ) {
    const degraded = createAuthenticationRoutes({
      ...base,
      memberUiState: {
        read: () => Promise.reject(new Error("the session reads once")),
        readSession,
        save: () => Promise.resolve({ status: "forbidden" }),
      },
      protectedSessions: {
        ...base.protectedSessions,
        resolve: () => Promise.resolve(resolvedSession),
      },
    });
    const degradedResponse = await degraded.request(
      "http://localhost/api/v1/session",
      { headers: { cookie: "kinship_session=active-session-token" } },
    );
    const degradedBody = await degradedResponse.json() as Record<
      string,
      unknown
    >;
    assert(
      degradedResponse.status === 200 && !("preferences" in degradedBody) &&
        sessionContext.safeParse(degradedBody).success,
      "unanswered preferences broke the resolved session",
    );
  }
});

Deno.test("[REL-139] a sign-in that needs a second factor holds the challenge cookie for fifteen minutes", async () => {
  const base = services(() => Promise.resolve(true));
  const app = createAuthenticationRoutes({
    ...base,
    protectedSessions: {
      ...base.protectedSessions,
      signIn: () =>
        Promise.resolve({
          challengeToken: "challenge-id.secret",
          status: "mfa-required" as const,
        }),
    },
  });
  const response = await app.request("http://localhost/api/v1/sessions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
    },
    body: JSON.stringify({
      email: "owner@example.test",
      password: "correct horse battery staple",
    }),
  });
  assertStatus(response, 202, "a factor is required");
  const cookie =
    response.headers.getSetCookie().find((line) =>
      line.startsWith("kinship_mfa=")
    ) ?? "";
  assert(
    cookie.includes("Max-Age=900"),
    `challenge cookie lives 15 minutes: ${cookie}`,
  );
});
