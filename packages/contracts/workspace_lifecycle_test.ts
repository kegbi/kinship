import document from "./openapi/openapi.json" with { type: "json" };

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("WORKSPACE-002 contract requires a current impact and exact confirmation", () => {
  const paths = document.paths as Record<string, Record<string, unknown>>;
  assert(
    paths["/api/v1/settings/workspace-lifecycle"]?.get !== undefined,
    "impact preview operation missing",
  );
  assert(
    paths["/api/v1/settings/workspace-lifecycle"]?.delete !== undefined,
    "workspace deletion operation missing",
  );
  const deletion = paths["/api/v1/settings/workspace-lifecycle"]?.delete as {
    readonly responses?: Record<string, unknown>;
  };
  assert(
    deletion.responses?.["429"] !== undefined,
    "workspace deletion contract omits bounded step-up attempts",
  );
  assert(
    paths["/api/v1/settings/workspace-lifecycle/reset"]?.post !== undefined,
    "workspace reset operation missing",
  );
  const schemas = document.components.schemas as Record<string, {
    readonly properties?: Record<
      string,
      { readonly required?: readonly string[] }
    >;
    readonly required?: readonly string[];
  }>;
  for (const field of ["confirmation", "impactToken"]) {
    assert(
      schemas.WorkspaceLifecycleConfirmation?.required?.includes(field),
      `destructive confirmation does not require ${field}`,
    );
  }
  // REL-137: the password is the re-authentication, asked for only once the
  // session is three hours old, so it is optional and still documented.
  assert(
    schemas.WorkspaceLifecycleConfirmation?.required?.includes("password") ===
        false &&
      schemas.WorkspaceLifecycleConfirmation?.properties?.password !==
        undefined,
    "destructive confirmation takes the password only past the grace",
  );
  assert(
    schemas.WorkspaceLifecyclePreview?.required?.includes("counts"),
    "preview omits current impact counts",
  );
  const impactCounts = schemas.WorkspaceLifecyclePreview?.properties?.counts
    ?.required;
  for (
    const field of [
      "activities",
      "auditEvents",
      "calls",
      "debts",
      "exports",
      "files",
      "gifts",
      "imports",
      "integrations",
      "journalPosts",
      "lifeEvents",
      "members",
      "messages",
      "notes",
      "operations",
      "people",
      "relationships",
      "reminders",
      "tasks",
    ]
  ) {
    assert(
      impactCounts?.includes(field),
      `preview impact omits delivered module count ${field}`,
    );
  }
});

Deno.test("[REL-137] every guarded route's 429 declares the Retry-After it sends", () => {
  const paths = document.paths as Record<
    string,
    Record<string, {
      readonly operationId?: string;
      readonly responses?: Record<string, {
        readonly headers?: Record<string, unknown>;
      }>;
    }>
  >;
  const guarded = [
    "createApiToken",
    "createWorkspaceExport",
    "deletePersonalIdentity",
    "deleteWorkspace",
    "leaveCurrentWorkspace",
    "resetWorkspace",
  ];
  const seen = new Set<string>();
  for (const methods of Object.values(paths)) {
    for (const operation of Object.values(methods)) {
      if (!operation.operationId || !guarded.includes(operation.operationId)) {
        continue;
      }
      seen.add(operation.operationId);
      assert(
        operation.responses?.["429"]?.headers?.["Retry-After"] !== undefined,
        `${operation.operationId} 429 omits Retry-After`,
      );
    }
  }
  assert(seen.size === guarded.length, "a guarded route is not documented");
});
