# Observability Contract

## Goals

Telemetry must answer:

- which user-visible operation failed and where;
- which workspace-scoped capability was attempted without exposing CRM content;
- whether API, database, worker, storage, mail, import/export, or an integration
  caused the failure;
- whether a retry is safe and whether it already succeeded;
- which release, schema version, and service instance produced the signal.

Telemetry is operational evidence, not a second audit log or analytics
warehouse.

## Correlation

Every request and background operation carries:

- trace ID and span ID;
- operation/use-case name;
- service and deployment identity;
- result class and stable application error code;
- duration;
- retry/attempt and idempotency identifiers when applicable;
- workspace and actor references only when policy allows their pseudonymous IDs.

HTTP responses expose a safe request/trace reference in problem details. Worker
jobs continue the originating trace when a durable carrier exists or start a
linked trace when it does not.

<!-- deno-fmt-ignore -->
Gateway-to-`web`-to-`api` requests preserve one correlation context, and each hop records its own service span.

## Structured Logs

Production code writes structured events through a telemetry port. `console`
calls are forbidden outside approved bootstrap/tool paths. Message strings do
not contain arbitrary user content; variable data uses allowlisted fields.

<!-- deno-fmt-ignore -->
Renderer telemetry uses safe route templates and redacts token path segments, query values, cookies, authorization data, verification and reset data, invitation data, MFA data, and compliance payloads. Token, MFA, invitation, and compliance pages use `Cache-Control: private, no-store`; the on-demand legal pages use `Cache-Control: no-cache` behind the gateway's five-minute shared copy; fingerprinted static assets use `Cache-Control: public, max-age=31536000, immutable`.

Minimum event classes:

- process startup, configuration validation, readiness transition, and shutdown;
- request completion and rejected authorization;
- database timeout/serialization/deadlock class without SQL parameter values;
- worker claim, success, retry, dead-letter/manual-attention state;
- import/export phase and aggregate counts;
- external adapter timeout/rate-limit/failure with provider-safe metadata;
- file metadata/object mismatch and quarantine state;
- migration lock, plan, checksum, apply, and failure.

## Metrics

Initial metrics remain low-cardinality:

- request rate, duration, and error class by route template;
- active/queued worker items, claim latency, attempts, and terminal failures;
- reminder occurrence generation/delivery lag and duplicate prevention;
- database pool saturation and query duration buckets;
- object-store and mail adapter duration/error class;
- import/export phase duration, entity counts, and reconciliation failures;
- process readiness and resource saturation.

Person IDs, raw workspace IDs, email addresses, route parameter values, and
free-text errors are forbidden metric labels.

## Traces

Trace application use cases and external boundaries. Do not create a span for
every trivial function. SQL spans use normalized operation/table information and
never record bound values containing personal data.

The person-profile trace should make independently loaded sections visible so a
slow optional section can be diagnosed without treating the entire profile as
one opaque request.

## Audit Versus Telemetry

`audit_events` records durable product/security facts visible to authorized
users. Operational logs and traces may expire and are not authoritative product
history. A successful domain action can deliberately emit both, but telemetry
failure must not corrupt the domain transaction and audit content must follow
the canonical schema.

## Health Endpoints

- Liveness checks only process responsiveness.
- Readiness checks mandatory dependencies with strict timeouts.
- Detailed diagnostics require administrative authorization and remain redacted.
- Public health responses never reveal versions, connection strings, provider
  accounts, stack traces, or schema internals.

## Retention And Failure Artifacts

Retention is environment-specific and documented before production. CI uploads
logs, traces, Compose diagnostics, schema reports, and Playwright traces only on
failure or when explicitly requested. Artifacts are treated as potentially
sensitive, have bounded retention, and are not publicly accessible.

## What Exists Today

The sections above are the target contract. This section records what the
repository implements now (GAP-039), so the two are never confused.

### Port Placement

- The `Logger` port, the closed event catalogue (`LogEvent`,
  `LOG_EVENT_SHAPES`), and the `Correlation` value live in the shared kernel,
  `packages/backend/shared-kernel/telemetry.ts`. The kernel is the one unit
  every layer may import, so a use case logs and carries correlation without
  importing `packages/backend/platform`, which the layer rule forbids.
- The adapter lives in `packages/backend/platform/telemetry/json_logger.ts`: one
  redacted JSON line per event on stdout. The API and worker composition roots
  construct it; nothing else does.
- The HTTP kit's request logging (`packages/http-kit/logging.ts`) writes through
  the kernel port. Tests use `recordingLogger()` from
  `packages/backend/testing/fakes.ts` or `silentLogger()` from the kernel.

### Event Catalogue

Only these events exist. The two gateway events are Nginx log formats; the
adapter accepts only `api.request`, `worker.job`, and `file.cleanup` and refuses
any other name.

| Event               | Emitted by                                                    | Fields                                                                                       |
| ------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `gateway.request`   | Nginx access log                                              | `method`, `route` (template), `status`, `duration_seconds`, `bytes_sent`, `request_id`       |
| `gateway.readiness` | Nginx readiness probe                                         | `boundary`, `state`, `status`, `dependency_status`                                           |
| `api.request`       | HTTP kit, one per API request                                 | `method`, `route` (registered pattern or `unmatched`), `status`, `duration_ms`, `request_id` |
| `worker.job`        | worker, per claimed occurrence, failed tick, or retention run | `job`, `request_id`, `attempt`, `outcome`, `duration_ms`                                     |
| `file.cleanup`      | files and people, one per unfinished cleanup                  | `reason`, `outcome`, `request_id`                                                            |

`worker.job` outcomes are the stable delivery codes `sent`, `retry`, `failed`,
`manual_attention`, `stale-claim`, and `processing-error`, plus the worker's
`unattended-driver-fault` and `tick-timeout` and the retention job's
`completed`. A failure is described by that code or by an HTTP status, never by
`error.message`.

The retention job (AUD-A2) logs one line per run as job
`authentication-retention`: `completed`, or `processing-error` when any module's
purge failed, with `attempt` 1 and the run's `duration_ms`. A failed purge does
not stop the others or fail the tick, and the run is retried an hour later.
`configuration-and-secrets.md` lists what it deletes.

A tick that throws (BEQ-09) does not end the worker. The loop logs it as job
`worker-tick` with outcome `processing-error`, a fresh `request_id`, and the
count of consecutive failed ticks as `attempt`. It then waits twice as long
after each consecutive failure, up to a minute. When the driver reports the
connection lost (a Postgres.js `CONNECTION_*` or `CONNECT_TIMEOUT` code, a
socket `ECONNRESET` or `EPIPE`, SQLSTATE class `08` or `57P01`–`57P03`, or the
pool's own `RESERVE_TIMEOUT`), it rebuilds the database pool before the next
tick.

A statement waits at most 30 seconds for a pooled connection (REL-131).
Postgres.js 3.4 can strand a reservation, handing one waiter to two connections
that each drop it, so the statement's promise never settles; the worker once sat
on one for five days with no socket open and nothing logged. Past the bound, the
statement fails with `RESERVE_TIMEOUT`, which the worker logs and reconnects
from like any lost connection; an API request, which the gateway has already
answered with a timeout by then, ends as unavailable instead of holding its
handler forever. A connection that arrives after the bound goes straight back to
the pool, or is let go if that pool has ended.

The pool has run on Postgres.js 4 since REL-135, whose rewritten pool does not
strand a reservation that way; the bound stays as defence against any wait that
never ends. The pool asks for 3.4's parameter typing (`infer: true`) so that raw
`sql` templates keep their meaning, and every launcher's `--allow-env` names the
`PG*` settings 4 reads, which include `PGMIN`, `PGSSLMODE`, and the
`PGQUERY_TIMEOUT` family as well as 3.4's.

Postgres.js can also fail outside any query: a connection that dies with a write
still queued throws from the driver's own timer and leaves that query unsettled.
While the loop runs, the worker listens for uncaught errors and unhandled
rejections. A driver fault (a lost-connection code, or an error with no code
raised inside Postgres.js before any application frame) is kept from ending the
process and fails the tick in flight, which is then logged, backed off, and
reconnected like any other lost connection. Any other uncaught error still ends
the process, and the container restarts it: that includes every statement error
and Postgres.js client error, such as a query the program forgot to await,
though the driver builds those too. A driver fault with no tick in flight fails
nothing and is only counted: before each tick, and once as the loop stops, a
nonzero count is logged as job `worker-tick` with outcome
`unattended-driver-fault`, the count as `attempt`, and `duration_ms` 0. On
shutdown a tick in flight has five seconds to finish, and closing the pool
whatever is left of them.

A tick has fifteen minutes to settle (REL-132). One that has not is waiting on
something that will not answer, so the loop logs job `worker-tick` with outcome
`tick-timeout`, closes the pool within the same five-second grace, and the
process exits with status 1 for the container's restart policy to start a clean
worker. An email the stuck tick had already recorded as attempted is reconciled
by the next worker rather than sent again; one that cannot be decided ends as
`manual_attention`, as for any worker that dies mid-send.

After each tick that worked, the deployed worker touches the file
`WORKER_HEARTBEAT_FILE` names (`/tmp/worker-heartbeat`, on a tmpfs). Its
container healthcheck reports unhealthy once that file is ten minutes old or
missing: every tick failing (the database is down, a role lost a grant) and a
tick that hangs look the same from outside, and `docker ps` or any monitor that
watches container health sees both. Development starts the worker without the
setting and keeps no heartbeat.

`file.cleanup` records a stored file that was due to go and is still there
(REL-082, REL-083): an avatar image a replacement (`avatar-replaced`), a failed
link (`avatar-unlinked`), a removal (`avatar-removed`, `avatar-held`), or a
merge (`merge-duplicate-avatar`) no longer draws, or an upload whose finalise
was refused (`upload-refused`). Its only outcome is `unavailable`. The line
carries the request identifier, which leads to the request's audit rows, and
never the file, the person, the workspace, or the filename.

### Redaction

The adapter enforces the catalogue at runtime, whatever a caller passes through
a cast or a spread:

- a field an event does not declare is stripped, so authorization values,
  cookies, query strings, person and workspace identifiers, CRM content, and
  free-form error text (the `forbiddenLogData` classes in
  `docs/planning/private-production-profile.json`) have nowhere to go;
- a declared field whose value is outside its class is stripped: a `route` must
  be a template without a query string or a UUID, a `code` must be a short
  lower-case token that is not a UUID, a `request_id` must match the request-ID
  rule, and numbers must be non-negative integers.

### Correlation

- The gateway forwards its own `$request_id` as `X-Request-Id` on every proxied
  location (`/api/v1/`, `/gateway-health`, and the on-demand legal pages;
  GAP-040) and logs it as `request_id` in `gateway.request`. A client-supplied
  `X-Request-Id` does not pass the gateway. The renderer forwards it on the
  legal page's API read (ADR 0007), so the API's line for that read carries the
  gateway's identifier; a page the gateway serves from its shared copy makes no
  API read.
- The API's request-ID middleware keeps a supplied `[\w-]{1,128}` value or mints
  a UUID, echoes it in the `X-Request-Id` response header, and logs it in
  `api.request`.
- The HTTP kit's session middleware puts the identifier on the resolved actor
  (`SessionActor.requestId`, including token-authenticated and workspace-scoped
  actors), so every use case that receives the actor receives its correlation.
- Each module's `describe…Event` forwards the actor's correlation as
  `AuditEvent.requestId`, and the one governance writer stores it as
  `payload.requestId` (`auditPayload` in `shared-kernel/audit_event.ts`). The
  canonical schema is unchanged: `audit_events.payload` is `jsonb`.
- The worker mints one correlation identifier per job run (one per claimed
  reminder occurrence); it appears in that run's `worker.job` line and in the
  delivery audit row's `payload.requestId`.
- `payload.requestId` is operational correlation, not product history. The
  audit-history read model drops it without marking the event redacted, and the
  portable JSON export does not contain audit events.

Not correlated yet: audit events written before an actor exists (registration,
authentication, invitation acceptance, legal acceptance) and the lifecycle
events built from a resolved session rather than an actor; the workspace-cleanup
reconciler, which logs nothing yet.

### Database Statements

AUD-G4 (BEQ-15) makes PostgreSQL observable without an application change or a
schema change; the settings and their reasons are in
[compose-contract.md](compose-contract.md#postgresql).

- **Statement statistics.** `compose.yaml` and `compose.dokploy.yaml` start the
  server with `shared_preload_libraries=pg_stat_statements`, so it aggregates
  calls, rows, and execution time per normalized statement from the first start.
  Preloading does not create the extension, and no migration does: the canonical
  schema stays unchanged. The statistics are cluster-wide, so an operator
  creates the extension once in the `postgres` maintenance database, never in
  the application database, and reads every database's statements there:

  ```sql
  -- psql -d postgres
  CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
  SELECT d.datname, s.calls, round(s.mean_exec_time) AS mean_ms, s.query
  FROM pg_stat_statements s JOIN pg_database d ON d.oid = s.dbid
  ORDER BY s.total_exec_time DESC LIMIT 20;
  ```

  The view stores statement text with `$n` placeholders, never a value the
  application binds.
- **Slow-statement log.** `log_min_duration_statement=250ms` writes one
  `duration: … statement:` line to the container log for any statement slower
  than the capacity profile's `representativeQuery` ceiling, and
  `log_parameter_max_length=0` leaves out its bind values. The application binds
  every value, so the line shows the statement text with `$n` placeholders. A
  statement an operator types with literals in `psql` is logged as typed.
- These are database-side signals, not the "database pool saturation and query
  duration buckets" metrics above: there is still no metrics port.

### Not Implemented

- There is no metrics port and no tracing port. Worker counts and durations are
  `worker.job` log events. A metrics port becomes worth adding when a consumer
  needs aggregated rates or saturation that log queries cannot answer (for
  example an alerting rule on reminder-delivery lag); a tracing port when a
  second hop (the renderer calling the API, or an external provider) needs spans
  rather than a shared request identifier.
- Problem-detail bodies do not repeat the request identifier; the `X-Request-Id`
  response header carries it.
- Logs are local only (`telemetry.thirdPartyExport` is `false`); retention is
  whatever the container runtime keeps.
