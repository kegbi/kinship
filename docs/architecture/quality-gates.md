# Quality Gates

Which tests and reviews a change needs is decided in one place,
[`docs/development/autonomous-delivery.md`](../development/autonomous-delivery.md).
This document describes the gates themselves.

## Coverage Contract

1. Production TypeScript stays at or above 80% line, branch, and function
   coverage, over the whole backend and over the whole web.
   `deno task test:coverage` measures both. CI runs it every night; no ticket
   has to.
2. Every delivered user-facing workflow and supported compatibility workflow has
   an end-to-end test.

E2E coverage is measured against the workflow catalog, not JavaScript source
lines. Generated code, declarations, exhaustive type-only helpers, and
unreachable defensive assertions may be excluded only through a reviewed,
documented allowlist. A blanket coverage-ignore comment is forbidden.

The canonical workflow inventory is
[`docs/product/user-flows.yaml`](../product/user-flows.yaml), and the canonical
page inventory is
[`docs/product/page-catalog.yaml`](../product/page-catalog.yaml). E2E tests
carry their flow ID in a Playwright annotation or title. The required gate must
reject unknown IDs, delivered required flows without tests, shipped routes
missing from the page catalog, and catalog references to unknown pages or
modules. Today `tools/product/flow_traceability_test.ts` (GAP-036) covers the
flow half: a required flow's missing or unannotated `testRefs`, a delivered flow
without a reference, and a spec annotation whose flow omits that spec, and
`tools/product/catalog_test.ts` checks that pages, shared surfaces, and flows
name only entries that exist. No gate yet compares the shipped routes with the
page catalog.

## Canonical Commands

`deno.json` declares the commands.
[`tools/tasks/run.ts`](../../tools/tasks/run.ts) runs the gates among them, and
[`tools/tasks/manifest.ts`](../../tools/tasks/manifest.ts) says what they cover
and with which permissions. A new suite needs no entry anywhere: it is found by
where it lives.

| Command                                                     | What it runs                                                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `deno task verify`                                          | everything the change since `main` can have broken; the one gate to run before a commit                 |
| `deno task test:unit [path...]`                             | the suites that need no container, backend and web, or the named files and folders                      |
| `deno task test:integration [name...]`                      | the Kysely type check, then the suites that need Docker, or those whose path contains a name            |
| `deno task check`                                           | the module boundaries, `deno check`, and `astro check`                                                  |
| `deno task check:architecture`                              | the module boundaries alone                                                                             |
| `deno task lint`                                            | `deno lint` plus ESLint over `apps/web/src`                                                             |
| `deno task fmt`, `deno task fix`, `deno task fmt:check`     | the formatter, and its non-mutating check                                                               |
| `deno task contracts:generate`, `deno task contracts:check` | the generated OpenAPI documents, TypeScript client, and tool catalog                                    |
| `deno task build`                                           | the Astro build, then what it ships: no React on public pages, and each page's bytes against its budget |
| `deno task test:schema`, `deno task test:schema:matrix`     | the canonical schema harness on the pinned PostgreSQL images                                            |
| `deno task test:e2e [Playwright arguments]`                 | Playwright against the production-like Compose stack                                                    |
| `deno task test:coverage`                                   | every unit and PostgreSQL suite but the timed one, against the 80% floor                                |
| `deno task test`                                            | unit, integration, and build                                                                            |
| `deno task deps:deno`, `deno task deps:node`                | frozen dependency installation                                                                          |
| `deno task deps:audit`, `deno task deps:audit:gate`         | the full advisory report, and the gate on high and critical ones                                        |
| `deno task dev`, `deno task dev:api`, `deno task dev:web`   | the local run targets                                                                                   |
| `deno task migration:apply`                                 | the versioned migration bundle                                                                          |
| `deno task ops <script>`                                    | the operator scripts `bootstrap`, `probe`, `recovery`, and `preflight`                                  |

`verify` compares the files on disk with the merge base of `main`. Static checks
and unit suites take seconds, so they always run whole. The PostgreSQL suites,
the container suites, the schema harness, and the web's checks run when a
changed file can reach them, and the report names what was left out. A step that
passed is remembered for exactly those files, so the push after a `verify`
repeats nothing. `--all` runs every step, and `--again` repeats those that
passed.

Suites run side by side, so none may count on another having run or on having
the machine to itself. Each PostgreSQL suite gets a database of its own, copied
from the one the gate has migrated (`tests/support/database.ts`), on a
disposable server whose settings differ from production only in what makes it
fast and forgetful (`compose.postgres-test.yaml`). Only the suite that holds a
read to a time runs alone.

The contract build writes five checked-in artifacts: internal OpenAPI, the full
generated TypeScript types and client barrel, bearer-only external OpenAPI, and
the agent tool catalog `packages/contracts/mcp/tools.json` (ADR 0009). Its unit
suites verify external operation filtering and complete reference closure, and
hold the catalog to the rule that every token-enabled route is a tool or a named
exclusion. The build uses the generator's existing environment permission
because openapi-typescript's debug dependency enumerates `process.env`, without
printing it. Public build checks include `/docs/api` and `/docs/mcp` in the
React-free inventory, and the MCP guide must render exactly the catalog's tools;
`API-002` covers signed-out reading/download and real bearer person/task/capture
automation across browsers. The MCP integration suite drives `POST /api/v1/mcp`
as a client would; `API-003` covers a real MCP client through the gateway with a
token minted in settings.

### Generated Kysely types

`packages/backend/platform/postgres/generated/database.ts` holds the Kysely
types of every `crm` table, keyed `crm.<table>` with snake_case columns, as
`kysely-codegen` (pinned in `deno.json`) introspects them from a disposable
database the repository's migration runner has just migrated. The canonical DDL
stays the only schema source; the file is derived output, never edited by hand,
excluded from `deno fmt` and from coverage, and exported to adapters as
`Database` from `platform/postgres/database.ts`. Regenerate it after a schema
version change with the task runner's `schema-types` verb, which needs no
`deno.json` task of its own:

```sh
DENO_NO_PACKAGE_JSON=1 deno run --allow-read --allow-run=deno,docker,pnpm \
  tools/tasks/run.ts schema-types          # add --check to compare only
```

`deno task test:integration` regenerates the types in memory from its own
freshly migrated database before any suite runs and fails unless they match the
committed file byte for byte, so CI's `integration` job fails whenever the DDL
and the generated types differ. The gifts adapters build their queries against
`Database`; the other modules adopt it in their own tickets.

`check:architecture` runs
[`tools/architecture/check_boundaries.ts`](../../tools/architecture/check_boundaries.ts),
the generic boundary checker GAP-005 added. Its seven rules validate
`module-boundaries.yaml` against
[`module-boundaries.schema.json`](module-boundaries.schema.json), prove every
canonical table has exactly one owning module, enforce the manifest's
`layerRules` over the import graph, measure every `crm.<table>` token in a
module's `adapters/` against that module's `ownsTables` and the tables of its
declared dependencies (narrowed only by `approvedCrossModuleReads`), report
dependency cycles, allow only declared composition roots to import a unit's
`composition.ts` (GAP-013), and refuse a `public.ts` that re-exports an adapter
value. The violations the repository already had are recorded in
[`tools/architecture/boundary-baseline.json`](../../tools/architecture/boundary-baseline.json),
which holds 14 ordinary reads of a declared dependency's tables; the gate fails
both on a violation missing from that file and on an entry in it that no longer
occurs, so the baseline can only shrink. `deno task check` and
`deno task verify` run it too.

### Dependency bootstrap

```text
deno task deps:deno
deno task deps:node
```

Both are frozen: `deno install --frozen --node-modules-dir=none` and
`pnpm install --frozen-lockfile`. Extra flags pass through, so an offline proof
is `deno task deps:deno --cached-only` and `deno task deps:node --offline`. It
must reuse only the explicit cache populated by the corresponding online run and
must leave both lockfiles byte-identical.

Deno must use `./deno.lock`; pnpm must keep one enabled, non-branch lockfile at
the workspace root. npm lifecycle scripts stay denied by default:
`pnpm-workspace.yaml` decides each one explicitly, and `deno.json` keeps an
empty `allowScripts`.

### Accepted dependency advisories

As of 2026-11-23, `deno task deps:audit` reports no advisories. The backend pins
`hono` 4.13.19 in `deno.json`, past the seven advisories fixed by 4.13.16, and
the DAV client in
`packages/backend/modules/integrations/adapters/dav/http_dav_client.ts` imports
`fast-xml-parser` 5.12.1, past `GHSA-474x-hrwr-fgx4`. A version imported by an
inline `npm:` specifier stays in `deno.lock` after the import moves, so a bump
of such an import regenerates the lockfile rather than adding to it.

As of the same date, `pnpm audit` reports one moderate advisory in the web and
tooling tree. Nothing gates on this report. `minimatch` 10.2.6,
`GHSA-g3hv-75wg-m249`, is a denial-of-service advisory fixed only in 11.0.1. It
reaches the tree only through the `shadcn` 4.23.0 CLI, whose `ts-morph` 26 asks
for `@ts-morph/common` 0.27 and thus `minimatch` ^10. The CLI is a developer
tool and never ships. It remains until a `shadcn` release moves off that line;
an override across the major is not used.

The web unit suites run on `happy-dom` 21.0.4, past `GHSA-c8p4-j97h-3vg8` (fixed
in 21.0.0) and `GHSA-834v-8h66-3h79` (fixed in 21.0.4). From 21.0.0, `happy-dom`
loads neither stylesheet links nor iframe pages unless a test enables them; no
web suite does. `happy-dom` runs only under Vitest and never ships.

`pnpm-workspace.yaml` carries one override: `fast-uri@3` resolves to 3.1.9.
`ajv` 8.20.0 asks for `fast-uri` ^3.0.1 and is shared as a peer of
`@hookform/resolvers`, so `pnpm update` keeps the locked release instead of
moving it to the fixed one. The override stays inside the major line `ajv` asks
for and is removed once `ajv` resolves a fixed release unaided.

Five advisories left the graph when MCP-E4 replaced `minio` with
`@aws-sdk/client-s3`, which adds none: two for `decode-uri-component`, one of
them high, and three for `stream-json`.

CI prints the complete report and then runs `deno task deps:audit:gate`, which
runs `deno audit --level=high` and fails on every high or critical advisory and
on every audit or registry error. The gate carries no exception. The temporary
tooling exception for `braces` 3.0.3,
[`GHSA-vfj7-8cjw-p6xm`](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm),
approved on 2026-10-04, ended on 2026-11-23: neither `deno audit` nor
`pnpm audit` reports it any longer, so the gate's special case for it was
removed. A developer still runs the ungated `deno task deps:audit` locally. No
pnpm audit suppression is configured.

The user also explicitly approved an exact release-age exemption on 2026-10-04
for `http-cache-semantics@4.3.0`, fixing `GHSA-ch52-4w7c-c8xp`. Its version and
registry integrity are locked. `pnpm-workspace.yaml` excludes only that version
from the normal 72-hour hold; all other supply-chain checks remain enabled.
Remove this exemption after 2026-10-07 02:56:05 UTC, when the release is 72
hours old. Astro uses this dependency in remote-image build caching.

## Static Enforcement

Enable strict TypeScript settings, including `strict`,
`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
`noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`,
`noUnusedParameters`, `useUnknownInCatchVariables`, and `verbatimModuleSyntax`.
Production code must not use `any`; unsafe assertions require a localized
validation boundary or an explanatory lint suppression.

Use member-specific Deno/TypeScript configuration when backend, worker, browser,
or generated-code library contexts differ. Root tasks aggregate the members.
Require explicit return types on exported application/module boundaries, not on
every small local function. Validate `unknown` at process and persistence
boundaries and use branded IDs for aggregate identifiers.

Deno lint should enable strict rules intentionally rather than relying only on
its recommended default set. Today `deno.json` enables the `recommended` tag
plus `eqeqeq`, and no project lint plugin exists: the graph checker behind
`check:architecture` enforces the import, layer, table, cycle, composition, and
public-surface rules, and the remaining items below are still targets rather
than gates. Together they should enforce at least:

- no cross-module imports into private folders;
- no module-to-module adapter or repository imports;
- no Hono, Zod, Kysely, driver, environment, filesystem, or network APIs in
  domain code;
- no environment access outside validated configuration/bootstrap code;
- no wall-clock construction inside domain/application code when an injected
  clock is required;
- no `console` logging in production paths; use the structured telemetry port;
- no circular package or module dependencies;
- no frontend import from backend internals;
- no unapproved edits or formatting of the synchronized canonical schema bundle.

The architecture checker also validates
[`module-boundaries.yaml`](module-boundaries.yaml), verifies exact one-owner
coverage of all canonical tables, rejects unknown dependencies and read-model
sources, and compares the implementation graph with the manifest. Do not depend
on an unstable CLI JSON format without a pinned compatibility test; use a
reviewed module-graph library or a repository-owned parser selected during
scaffolding.

Test custom lint rules with Deno's lint-plugin test API once one exists. Keep an
explicit, minimal allowlist for read models and composition roots; today those
are `readModels[].sourceModules`, `compositionRoots`, and
`approvedCrossModuleReads` in `module-boundaries.yaml`.

Deno lint does not parse `.astro` templates. `deno task check` therefore also
runs `astro check`, although its warnings do not fail the gate yet (the accepted
requirement is warnings treated as failures), and `deno task lint` runs a
targeted ESLint flat configuration
([`eslint.config.js`](../../eslint.config.js)) over `apps/web/src` for
`eslint-plugin-astro`, Astro accessibility rules, and the official React hooks
rules on interactive islands. Do not duplicate all generic TypeScript style
rules in ESLint; Deno remains their canonical owner.

## Test Layers

| Layer                   | Purpose                                                                     | Environment                                              |
| ----------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------- |
| Unit                    | Domain values, invariants, policies, application branching, serialization   | Deno without network/database permissions where possible |
| Adapter contract        | Every adapter implementation satisfies the same port contract               | Real dependency or deterministic protocol fixture        |
| Integration             | SQL, transactions, constraints, locking, auth, storage, external boundaries | Disposable Compose services; real PostgreSQL             |
| Schema                  | Apply/teardown, catalog introspection, mappings, tenancy, import edge cases | Fresh supported PostgreSQL versions                      |
| Frontend unit/component | Astro utilities and interactive islands                                     | Vitest and DOM/browser component harness as appropriate  |
| API contract            | OpenAPI validity, generated-client drift, RFC 9457 errors                   | Built API or in-process HTTP adapter                     |
| E2E                     | Complete user and Monica compatibility workflows                            | Production-like Compose stack with Playwright            |

A backend unit test sits next to the file it exercises: `application/x.ts` is
tested by `application/x_test.ts`, `domain/x.ts` by `domain/x_test.ts`, and an
adapter or transport file the same way inside its own folder. A suite that
exercises several files with separate behaviours is split per file rather than
kept whole at the module root, and no `_test.ts` sits at a module or read-model
root.

Run Playwright against Chromium, Firefox, and WebKit in CI (see
[CI Stages](#ci-stages) for when each runs). Add automated accessibility checks
such as axe to each representative page state, plus keyboard-only workflow
assertions. Accessibility checks complement, rather than replace, semantic
component tests.

- Byte budgets: `deno task build` holds each page's JavaScript and CSS to its
  budget, and static and public pages ship no React
  ([ADR 0006](decisions/0006-ui-stack-shadcn-react-islands.md)).
- Island readiness: each island sets `data-island-ready` after hydration, and
  E2E waits on that marker before interacting with the island.

Use mutation testing selectively for the highest-risk identity,
workspace-isolation, partial-date, reminder, and import logic after the baseline
suite is fast and stable. Mutation score is a diagnostic initially, not a
substitute for the 80% coverage gate.

## Required Schema Tests

The baseline database harness is
[`tools/schema/validate_postgres.ts`](../../tools/schema/validate_postgres.ts).
Run `deno task test:schema:matrix` for the pinned PostgreSQL 18 primary image
and PostgreSQL 17 compatibility image. Each schema version's `*_validation.json`
records its verified result and the PostgreSQL versions it ran on.

Before implementation migrations are accepted, CI must prove all requirements
already named in `AGENTS.md`, including:

- clean apply on an empty supported PostgreSQL instance;
- repeatable teardown or tested down/restore procedure;
- schema catalog introspection against the audited table, column, constraint,
  index, and foreign-key expectations;
- generated Kysely type drift detection (in place: the `test:integration` drift
  check above);
- rejection of every cross-workspace relationship path;
- Monica import idempotency and complete table/column mapping fixtures;
- all partial-date precisions and invalid combinations;
- reminder regeneration, time-zone, and daylight-saving cases;
- missing, quarantined, and inaccessible attachments;
- proof that imported legacy credentials are not activated.

Run these tests against PostgreSQL, not an in-memory substitute or SQLite
compatibility layer.

The baseline harness covers the database-enforceable subset now, and
`test:integration` checks generated Kysely drift. Cross-workspace application
rejection, complete importer semantics, time-zone-aware reminder generation,
object-store behavior, and credential activation require application code and
must be added without weakening the existing database checks.

Apart from generated-type drift, those application-boundary proofs now run in
`deno task test:integration`: cross-workspace negatives in the module and
read-model suites (GAP-037), the `IMPORT-001` suite's atomicity, idempotency,
and inactive legacy credentials, time-zone-aware reminder generation in the
planning suites, and object-store timeout, missing-object, and
quarantined-object cases against a pinned RustFS
(`files_object_store_postgres_test.ts`).

## Deno Dependency and Security Gates

CI's Deno version matches the one pinned in `.tool-versions`, and CI executes:

- frozen dependency installation (`deno task deps:deno`, `deno task deps:node`);
- `deno fmt --check` only on owned, supported paths;
- `deno lint` with the recommended rules plus `eqeqeq` (no architecture plugin;
  the boundary checker runs as `check:architecture`);
- `deno check` over all backend code, tools, and tests;
- `deno test` with Deno's default leak detection;
- the 80% coverage floor, nightly;
- `deno audit`, failing at high severity, with the documented exceptions above.

Still targets rather than gates: `astro check` warnings treated as failures,
randomized test ordering, a dependency freshness review of `deno outdated`, and
an executable check that npm lifecycle-script decisions (`allowBuilds` in
`pnpm-workspace.yaml`) and Deno runtime permissions match explicit allowlists.
`minimumDependencyAge` in `deno.json` and `minimumReleaseAge` in
`pnpm-workspace.yaml` hold new versions back for 72 hours.

Tests should run with the smallest permissions that fit their layer. A test
unexpectedly requiring broad filesystem, network, environment, subprocess, FFI,
or system access is a review signal. Never normalize `--allow-all` as the CI
default.

## Hooks

Deno has no Git-hook manager, so Lefthook calls the repository's own commands
([`lefthook.yml`](../../lefthook.yml)):

- pre-commit: `deno fmt --check`, `deno lint`, and ESLint for Astro templates,
  on the staged files only. It reports; it never rewrites or stages a file.
  `deno task fix` is an explicit developer action.
- pre-push: `deno task verify`, which skips what has already passed on the same
  files.

Lefthook is pinned as an exact dev dependency. Its npm `postinstall`, which
would run `lefthook install`, is denied in `pnpm-workspace.yaml`, and the
configuration sets `no_auto_install`: one `.git` directory is shared by every
worktree of this repository, so installing the hooks stays the explicit
developer action `pnpm exec lefthook install`. Hooks give feedback early and can
be bypassed; CI is authoritative.

## CI Stages

[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs on every pull
request, on pushes to `main`, nightly at 03:00 UTC, and on manual dispatch. Each
job installs the pinned runtimes and the frozen dependencies, then runs the same
`deno task` commands a developer runs locally. No job waits for another.

| Job           | When                          | What it runs                                                                                                           |
| ------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `static`      | every run                     | `fmt:check`, `lint`, `check`, `contracts:check`, `deps:audit` (the full report), and `deps:audit:gate` (high severity) |
| `unit`        | every run but the nightly one | `test:unit`, then `build`                                                                                              |
| `integration` | every run but the nightly one | `test:integration`: the PostgreSQL suites in two shards, and the container suites                                      |
| `schema`      | every run but the nightly one | `test:schema` against the pinned PostgreSQL image                                                                      |
| `e2e`         | every run                     | `test:e2e` in three shards, with traces uploaded on failure: Chromium; nightly and by hand also Firefox and WebKit     |
| `coverage`    | nightly, manual               | `test:coverage`, which runs every unit and PostgreSQL suite but the timed one                                          |
| `images`      | `main`, manual                | production builds of `Dockerfile.api` and of the `web` and `gateway` targets of `Dockerfile.web`                       |

A failure that only Firefox or WebKit shows is reported within a day. Run the
workflow by hand on a branch to have every browser and the coverage figure
before a release or after a change to browser-dependent behavior. The nightly
run skips its jobs when its commit has already passed a nightly or manual run; a
failed lookup skips nothing. A date-dependent failure or a new advisory on an
unchanged `main` is therefore reported by the next commit or manual run.

[`tools/pipeline_contract_test.ts`](../../tools/pipeline_contract_test.ts)
guards what no run would report: a task the workflow or a hook names must exist,
every shard of a split run must run, and CI and the images must use the versions
in `.tool-versions`.

Still missing: the page-catalog route gate, container image scanning, and
artifact publication beyond the Playwright traces.
