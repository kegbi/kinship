import document from "./openapi/openapi.json" with { type: "json" };

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("AUTH-005 contract exposes preview, leave, and reauthenticated identity deletion", () => {
  const paths = document.paths as Record<string, Record<string, unknown>>;
  assert(
    paths["/api/v1/settings/personal-lifecycle"]?.get !== undefined,
    "impact preview operation",
  );
  assert(
    paths["/api/v1/settings/personal-lifecycle"]?.delete !== undefined,
    "personal identity deletion operation",
  );
  assert(
    paths["/api/v1/settings/personal-lifecycle/leave"]?.post !== undefined,
    "leave operation",
  );
  const schemas = document.components.schemas as Record<
    string,
    { readonly required?: readonly string[] }
  >;
  // REL-137: the password is the re-authentication, asked for only once the
  // session is three hours old, so it is an optional member of the input and
  // the server answers 403 reauthentication_required when it is needed.
  assert(
    schemas.PersonalIdentityDeletionInput?.required?.includes("password") ===
      false,
    "deletion takes the reauthentication credential only past the grace",
  );
  assert(
    (document.components.schemas as Record<string, {
      readonly properties?: Record<string, unknown>;
    }>).PersonalIdentityDeletionInput?.properties?.password !== undefined,
    "and still documents it",
  );
  assert(
    schemas.PersonalIdentityDeletionInput?.required?.includes("confirmation"),
    "deletion requires exact confirmation",
  );
  assert(
    schemas.PersonalLifecycleConfirmation?.required?.includes("password") ===
      false,
    "leave takes the current password only past the three-hour grace (REL-137)",
  );
  assert(
    schemas.PersonalLifecyclePreview?.required?.includes("blockingWorkspaces"),
    "preview includes final-owner impact",
  );
  const leave = paths["/api/v1/settings/personal-lifecycle/leave"]?.post as {
    readonly responses?: Record<string, unknown>;
  };
  assert(leave.responses?.["429"] !== undefined, "step-up rate limit response");
  assert(
    JSON.stringify(schemas.PersonalLifecyclePreview).includes("suspended"),
    "preview includes non-left suspended memberships",
  );
});
