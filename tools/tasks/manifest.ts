/**
 * What the verbs in `tools/tasks/run.ts` run, and with which authority.
 *
 * Suites are found by where they live, so a new test file is picked up without
 * an entry here:
 *
 * - unit: every `_test.ts` under `UNIT_ROOTS`, and Vitest's suites under
 *   `apps/web`. They need no container.
 * - integration: `tests/integration`, against a disposable PostgreSQL, and the
 *   few suites in `CONTAINER_SUITES` that start containers of their own.
 */

import { E2E_PROCESS_BINARIES } from "../e2e.ts";

export type PermissionScope = "all" | readonly string[];

export interface Permissions {
  readonly env?: PermissionScope;
  readonly read?: PermissionScope;
  readonly write?: PermissionScope;
  readonly net?: PermissionScope;
  readonly run?: readonly string[];
}

// --- Suites --------------------------------------------------------------

/** Where the Deno unit suites live, beside the code they exercise. */
export const UNIT_ROOTS = [
  "apps/api",
  "apps/worker",
  "packages",
  "tools",
] as const;

/** Where the PostgreSQL suites live. */
export const DATABASE_SUITES = "tests/integration";

/** Applies every schema version since v1, so it runs longer than any other. */
export const MIGRATION_SUITE = `${DATABASE_SUITES}/migrations_postgres_test.ts`;

/** Holds a read to a time, which suites beside it would take from it. */
export const TIMED_SUITE =
  `${DATABASE_SUITES}/people_directory_capacity_postgres_test.ts`;

/** Suites under `UNIT_ROOTS` that start containers, so `integration` runs them. */
export const CONTAINER_SUITES = [
  "tools/gateway_log_capture_test.ts",
  "tools/operations/dokploy_compose_test.ts",
  "tools/operations/object_storage_compose_test.ts",
  "tools/operations/private_production_compose_test.ts",
] as const;

/** Reads what `astro build` ships, so only the `build` verb can run it. */
export const BUILD_OUTPUT_SUITE = "tools/web_build_output_test.ts";

/**
 * The backup and restore rehearsal. It needs `pg_dump` and `pg_restore` on the
 * host, so no gate runs it. By hand: `deno test --allow-all` with this path.
 */
export const RECOVERY_REHEARSAL =
  "tools/operations/private_production_recovery_boundary_test.ts";

/** What the unit verb leaves out of `UNIT_ROOTS`. */
export const NOT_UNIT: readonly string[] = [
  ...CONTAINER_SUITES,
  BUILD_OUTPUT_SUITE,
  RECOVERY_REHEARSAL,
];

/** Docker is missing on purpose: a suite that needs it is not a unit suite. */
export const UNIT_PERMISSIONS: Permissions = {
  env: "all",
  net: ["127.0.0.1"],
  read: "all",
  run: ["deno", ...E2E_PROCESS_BINARIES.filter((name) => name !== "docker")],
  write: [".artifacts", ".tls/e2e"],
};

export const INTEGRATION_PERMISSIONS: Permissions = {
  env: "all",
  net: "all",
  read: "all",
  run: ["docker"],
  write: [".tls/e2e"],
};

// --- Coverage ------------------------------------------------------------

/**
 * The floor for lines, branches and functions over the whole backend; Vitest
 * holds the web to the same one. It is a safety net CI checks every night, not
 * something a change has to aim for.
 */
export const COVERAGE_FLOOR = 80;

/** The production code the backend figure measures. */
export const COVERAGE_INCLUDE = [
  "apps/api",
  "apps/worker",
  "packages",
  "tools/migrations",
] as const;

/** Suites, their helpers, and generated code are not production code. */
export const COVERAGE_EXCLUDE = [
  "test\\.(js|mjs|ts|jsx|tsx)$",
  "\\.test-helper\\.ts$",
  "packages/backend/testing/",
  "/generated/",
] as const;

// --- Type check and build ------------------------------------------------

/** Every TypeScript tree Deno compiles, tests included. `apps/web` is Astro's. */
export const CHECK_ROOTS = [
  ...UNIT_ROOTS,
  DATABASE_SUITES,
  "tests/support",
] as const;

export const ARCHITECTURE_CHECKER = "tools/architecture/check_boundaries.ts";

// --- Environment names ---------------------------------------------------

/** Postgres.js configuration names accepted by the platform pool. */
export const POSTGRES_ENV = [
  "PGHOST",
  "PGPORT",
  "PGUSERNAME",
  "PGUSER",
  "PGDATABASE",
  "PGPASSWORD",
  "PGMAX",
  "PGSSL",
  "PGSSLNEGOTIATION",
  "PGIDLE_TIMEOUT",
  "PGCONNECT_TIMEOUT",
  "PGMAX_LIFETIME",
  "PGMAX_PIPELINE",
  "PGBACKOFF",
  "PGKEEP_ALIVE",
  "PGPREPARE",
  "PGDEBUG",
  "PGFETCH_TYPES",
  "PGPUBLICATIONS",
  "PGAPPNAME",
  "PGTARGETSESSIONATTRS",
  "PGTARGET_SESSION_ATTRS",
  // Postgres.js 4 reads these as well (REL-135).
  "PGMIN",
  "PGSSLMODE",
  "PGCHANNEL_BINDING",
  "PGCHANNELBINDING",
  "PGREQUIRE_AUTH",
  "PGREQUIREAUTH",
  "PGQUEUE_TIMEOUT",
  "PGQUERY_TIMEOUT",
  "PGCANCEL_TIMEOUT",
  "PGSCHEDULER",
  "PGINFER",
  "PGSLOT",
] as const;

const OBJECT_STORAGE_ENV = [
  "OBJECT_STORAGE_ACCESS_KEY",
  "OBJECT_STORAGE_BUCKET",
  "OBJECT_STORAGE_HOST",
  "OBJECT_STORAGE_PORT",
  "OBJECT_STORAGE_REQUEST_TIMEOUT_MS",
  "OBJECT_STORAGE_SECRET_KEY",
  "OBJECT_STORAGE_USE_SSL",
] as const;

const AUTH_ENV = [
  "AUTH_MFA_ENCRYPTION_KEYSET",
  "AUTH_MINIMUM_RESPONSE_MS",
  "AUTH_SIGN_IN_DEVICE_KEYSET",
  "AUTH_THROTTLE_SUBJECT_KEYSET",
] as const;

// --- Operator scripts ----------------------------------------------------

export interface OperatorScript {
  readonly id: string;
  readonly script: string;
  readonly permissions: Permissions;
}

export const OPERATOR_SCRIPTS: readonly OperatorScript[] = [
  {
    // The only step that connects as the database superuser: it creates or
    // corrects the roles schema v14 relies on (ADR 0008). Compose runs the
    // same script in its `bootstrap` service.
    id: "bootstrap",
    script: "tools/migrations/bootstrap.ts",
    permissions: {
      env: [
        "DATABASE_URL",
        ...POSTGRES_ENV,
        "POSTGRES_APP_PASSWORD",
        "POSTGRES_MIGRATOR_PASSWORD",
        "POSTGRES_WORKER_PASSWORD",
      ],
      net: "all",
    },
  },
  {
    id: "probe",
    script: "tools/operations/private_production_probe.ts",
    permissions: {
      net: "all",
      read: ["docs/planning/private-production-profile.json"],
    },
  },
  {
    id: "recovery",
    script: "tools/operations/private_production_recovery.ts",
    permissions: {
      env: [
        "DATABASE_URL",
        "RECOVERY_DATABASE_URL",
        "PRIVATE_PRODUCTION_WRITES_QUIESCED",
        "PRIVATE_PRODUCTION_ISOLATED_TARGET",
        ...OBJECT_STORAGE_ENV,
        "RECOVERY_OBJECT_STORAGE_ACCESS_KEY",
        "RECOVERY_OBJECT_STORAGE_BUCKET",
        "RECOVERY_OBJECT_STORAGE_HOST",
        "RECOVERY_OBJECT_STORAGE_PORT",
        "RECOVERY_OBJECT_STORAGE_SECRET_KEY",
        "RECOVERY_OBJECT_STORAGE_USE_SSL",
        ...POSTGRES_ENV,
      ],
      net: "all",
      run: ["pg_dump", "pg_restore"],
      read: [
        "docs/planning/private-production-profile.json",
        "personal-crm-schema",
        ".artifacts/private-production-recovery",
      ],
      write: [".artifacts/private-production-recovery"],
    },
  },
  {
    id: "preflight",
    script: "tools/operations/private_production_preflight.ts",
    permissions: {
      env: [
        "APP_ENV",
        ...AUTH_ENV,
        "DATABASE_URL",
        "GATEWAY_TLS_CERTIFICATE_PATH",
        "GATEWAY_TLS_PRIVATE_KEY_PATH",
        "INTEGRATIONS_DAV_ENABLED",
        "INTEGRATIONS_ENCRYPTION_KEYSET",
        ...OBJECT_STORAGE_ENV,
        "POSTGRES_DB",
        "POSTGRES_APP_PASSWORD",
        "POSTGRES_MIGRATOR_PASSWORD",
        "POSTGRES_PASSWORD",
        "POSTGRES_WORKER_PASSWORD",
        "POSTGRES_USER",
        "PRIVATE_PRODUCTION_ARCHIVE_ENCRYPTED_AT_REST",
        "PRIVATE_PRODUCTION_ARCHIVE_KEY_RECOVERY_VERIFIED",
        "PRIVATE_PRODUCTION_SECRET_STORE_READY",
        "PUBLIC_WEB_ORIGIN",
        "SMTP_FROM",
        "SMTP_HOST",
        "SMTP_PASSWORD",
        "SMTP_PORT",
        "SMTP_SECURITY",
        "SMTP_USERNAME",
      ],
      read: ["docs/planning/private-production-profile.json"],
    },
  },
];

// --- Permission flags ----------------------------------------------------

/**
 * The environment names the S3 SDK (`@aws-sdk/client-s3`) reads however it is
 * configured: two Lambda probes in `@aws/lambda-invoke-store` when it loads,
 * and its Node-version warning switch whenever it builds a client. A process
 * that loads the SDK ignores exactly these, so they read as unset; none is
 * granted (MCP-E4). The API and worker commands carry the same list.
 */
export const OBJECT_STORAGE_SDK_IGNORED_ENV = [
  "AWS_LAMBDA_BENCHMARK_MODE",
  "AWS_LAMBDA_NODEJS_NO_GLOBAL_AWSLAMBDA",
  "AWS_SDK_JS_NODE_VERSION_SUPPORT_WARNING_DISABLED",
] as const;

function scopeFlag(name: string, scope: PermissionScope | undefined): string[] {
  if (scope === undefined) return [];
  if (scope === "all") return [`--allow-${name}`];
  if (scope.length === 0) return [];
  return [`--allow-${name}=${scope.join(",")}`];
}

/**
 * Renders a permission set as Deno command-line flags. Any Deno process here
 * may load the S3 SDK through a composition root, and ignoring a name grants
 * nothing, so every one ignores the SDK's unconditional probes alike.
 */
export function permissionFlags(permissions: Permissions = {}): string[] {
  return [
    ...scopeFlag("read", permissions.read),
    ...scopeFlag("write", permissions.write),
    ...scopeFlag("env", permissions.env),
    `--ignore-env=${OBJECT_STORAGE_SDK_IGNORED_ENV.join(",")}`,
    ...scopeFlag("net", permissions.net),
    ...scopeFlag("run", permissions.run),
  ];
}
