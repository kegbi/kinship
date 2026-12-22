# Backend Architecture

## Architecture Style

Start with a modular monolith. Deploy the API and background worker as separate
processes from the same backend image, while keeping one codebase and one
PostgreSQL database. This preserves strong module boundaries without paying the
operational and transactional cost of premature microservices.

Each bounded context is a vertical module with a small hexagonal core:

```text
HTTP / worker trigger
        |
        v
transport adapter -> application use case -> domain
                           |
                           v
                         ports
                           ^
                           |
              PostgreSQL / file / mail adapters
```

Frameworks are implementation details at the edges. A module's domain and use
cases must remain runnable in tests without Hono, PostgreSQL, Deno environment
access, the filesystem, or a network.

## Repository Shape

```text
apps/
  api/                    # Deno HTTP composition root
  worker/                 # Deno background composition root
  web/                    # Astro frontend
packages/
  backend/
    bootstrap/            # configuration and concrete dependency wiring
    platform/             # narrowly scoped shared infrastructure adapters
    modules/
      identity/
        domain/
        application/
        ports/
        adapters/postgres/
        transport/http/
      people/
      interactions/
      reminders/
      ...
    read-models/           # explicitly approved cross-module read queries
  contracts/              # OpenAPI artifact and generated consumer types
tools/                    # repository checks, schema verification, generators
```

The scaffold-level path and entry-point contract is now accepted in
[`repository-layout.md`](repository-layout.md). The sketch above is
illustrative; where it differs in detail, that contract and
[`module-boundaries.yaml`](module-boundaries.yaml) are authoritative.

## Dependency Rules

1. `domain` is pure TypeScript. It may depend only on its own domain code and a
   deliberately tiny shared kernel.
2. `application` owns use cases, authorization, transaction boundaries, and
   ports. It depends on domain code, never on concrete adapters.
3. `ports` are capability-specific interfaces owned by the consuming module. Do
   not create a generic base repository abstraction.
4. `adapters` implement ports for PostgreSQL, object storage, email, clocks,
   identifiers, and external services.
5. `transport` maps HTTP/auth/validation concerns to application commands and
   maps results to API responses. Hono, Zod, cookies, and OpenAPI annotations
   stay here.
6. Composition roots are the only locations allowed to instantiate concrete
   adapters and inject them into use cases. Do not use a global mutable service
   locator.
7. A module may call another module only through its public application facade
   or a published domain contract. It may not import the other module's
   repositories, database adapter, or private entities.
8. Cross-module projections and dashboards use named, read-only read models.
   Their joins are explicit exceptions, tested for tenancy, and cannot perform
   writes.
9. Optional modules such as billing, DAV, weather, OAuth integrations, and
   operations may depend on core contracts; core modules must not depend on
   optional module implementations.

The shared kernel should contain only stable primitives such as branded
identifiers, result/error types, clocks, instants, and explicit partial-date
values. It must not become a generic `utils` package.

## Module Boundaries

Align bounded contexts with the canonical schema and the product contract, not
necessarily one module per table:

- identity and access;
- workspaces and workspace configuration;
- people, contact methods, addresses, and personal details;
- relationships and groups;
- interactions and communications;
- journal and life events;
- tasks, reminders, and notifications;
- files and attachments;
- gifts and debts;
- import and export;
- integrations;
- API clients/tokens/webhooks;
- compliance and audit;
- billing and operations as optional outer modules.

The accepted module IDs, exact table ownership, allowed module dependencies,
public entry points, events, and read models are recorded in
[`module-boundaries.yaml`](module-boundaries.yaml). Refining them requires
dependency evidence from use cases and a synchronized manifest/documentation
change. Do not split modules into services merely because their tables are
grouped separately.

## Person Profile Read Composition

The product has one canonical person workspace at `/app/people/:personId`. It
composes identity, profile facts, relationships, life events, notes,
communications, activities, tasks, reminders, gifts, debts, documents, and
photos on the same user-facing surface.

This does not turn `people` into a module that owns all those tables. The
`person-profile` read model is an explicit query-only exception allowed to read
the source modules named in the boundary manifest. It cannot write, return raw
database rows as process contracts, or expose a general query builder.

Every profile mutation calls the public application facade of the module that
owns the changed data. The API may compose those facades; the profile read model
may not bypass them. Heavy sections can be loaded independently so one optional
failure does not make the complete profile unavailable.

## Data Access and Transactions

- Canonical, immutable SQL migrations create the database. ORM/query-builder
  declarations must not generate competing DDL.
- Generate Kysely database types from a clean PostgreSQL instance after
  migrations apply. Generated types describe storage; they are not domain
  entities or API contracts.
- Application services own transactions. Repositories accept a
  transaction/session capability when a use case needs atomic work.
- Keep SQL in the module that owns the write model. Approved read models may
  join across modules for queries only.
- Avoid exposing raw query-builder instances outside adapters.
- Concurrency-sensitive use cases must use explicit PostgreSQL constraints, row
  locks, advisory locks, or compare-and-swap semantics and must have race tests.
- Every API statement runs under a 10-second `statement_timeout`, below the
  gateway's 15 seconds, so a stalled database answers 503 rather than hanging
  until the gateway's 504. The worker's pool, which no gateway waits on, uses
  five minutes. Pools keep idle connections for two minutes, recycle each
  connection after thirty, and prepare every parameterized statement (AUD-K3).

### Contact import writes (GAP-050)

A vCard or CSV import commits each new person's contact methods, addresses,
dates, and occupation through `PeopleImportBoundary.addDetails`, and its note
through `InteractionImportBoundary.addNote`, inside the import's one commit
transaction. Both are the owning modules' import boundaries, not their profile
editors, and they differ from those editors in two deliberate ways:

- they do not consult `workspace_profile_modules`, so a section the workspace
  has hidden still receives the imported rows, which appear if the section is
  shown again; and
- they record no per-fact or per-note audit event. The import run's own
  `import.started`, `import.validated`, and `import.committed` events, with the
  staging rows in `data_import_entities`, are the audit trail for everything a
  commit wrote.

The same values are still validated by the people module's own profile-fact and
important-date rules, and each imported date is handed to planning's reminder
publisher as a typed one is.

### DG-06A onboarding and invitation coordination

The authoritative decision is
[`ADR 0004`](decisions/0004-onboarding-invitation-and-atomic-audit-coordination.md).

A workspaces-owned, use-case-specific application service coordinates both
first-user/workspace creation and invitation acceptance. Identity is called only
through its public application facade, and each module retains ownership of its
tables and writes.

The workspaces application service owns one transaction/session boundary for the
identity, workspace membership, invitation, and required governance audit
effects. The composition root registers the synchronous, transaction-scoped
governance audit handlers and supplies the same transaction/session capability
to every participant. This is distinct from durable asynchronous delivery and
does not create a workspaces-to-governance dependency.

Any failed required effect triggers all-or-nothing rollback. After all effects
succeed, the service verifies explicit success postconditions before commit; any
unmet postcondition also triggers rollback. A participant is not permitted to
use a private adapter import or direct cross-module table write, and this
specialization does not introduce a generic horizontal coordinator.

FND-002 records this contract but does not implement or prove the application
behavior, rollback, or postconditions. Protected walking-skeleton and Slice 1
executable proof remains required.

### Person merge coordination

A person merge (GAP-049, `PEOPLE-008`) applies the same rule to a people-owned
use case. `people` declares one `PersonMergeParticipant` port; each module that
owns rows naming a person implements it for its own tables only, and
`apps/api/composition.ts` registers the participants, in relink order, the way
it assembles the workspace-cascade impact map. The people use case runs every
participant inside the one people transaction, relinks its own tables last,
soft-deletes the duplicate, and checks its postconditions before commit: every
reference counted before is relinked or removed, none is left, and the audit row
reads back. Any failure rolls the whole merge back. `people` imports no
participant module, and no participant writes a table it does not own. An
integration guard compares the registered participants with every foreign key to
`crm.people` in the canonical schema. The one audit exception:
`audit_events.person_id` is re-pointed to the survivor, which the schema already
treats as mutable through `ON DELETE SET NULL`; an event's action, payload,
actor, and time are never changed. A participant may also `inspect` the pair
before anything moves, to refuse it or to name a value only the primary keeps;
the preview and the merge share that inspection, and the merge refuses a
confirmation whose conflicts digest no longer matches the locked pair's.

A pair the duplicate review offers can instead be marked as not duplicates
(REL-064). The people `PersonDuplicateDismissals` use case, behind
`POST /api/v1/people/duplicates/dismissals`, revalidates the member
(`people.write`) under lock, which is also what ties `dismissed_by_member_id` to
the pair's workspace, share-locks both undeleted people inside that workspace,
stores the pair once in `person_duplicate_dismissals`, lower id first, and
audits `people.duplicate-dismissed` with the two ids only. That one event is
filed under the lower-id person (`person_id` and `subject_id`), with both ids in
its payload, so it appears in the workspace audit and in only that person's
history; the other person's history does not show it (REL-090). The decision is
one fact about the pair, and one audit row per decision keeps the workspace
audit from listing it twice; a person history that names every pair a person
belongs to would come from `person_duplicate_dismissals` itself, not from a
second event. Dismissing a dismissed pair writes and audits nothing. The
`people-directory` read model leaves a dismissed pair out of every member's
review; a merge relinks the duplicate's decisions, and the people
workspace-cascade digest includes them. There is no undo.

### Bulk directory actions

Bulk directory actions (GAP-051, `PEOPLE-009`) add no write path. The people use
case runs each selected person through the single-person use case, in its own
transaction: archive and restore through the lifecycle, and tagging through the
tags profile fact. So each person gets that use case's permission, audit event,
and postconditions, and one refused person never rolls another back. The answer
is per person and partial success is ordinary. Only a malformed request, an
actor who lost access, or a tag outside the workspace refuses the whole request.
The tag is checked once through a `PeopleBulkTagLookup` port that people answers
from its own `crm.tags`: one workspace-scoped existence check by id, inside the
transaction that revalidates the actor. The selection vCard is an
`import-export` use case. It reads each person through the existing people
export boundary, audits each download as the single card does, and joins the
cards with the all-people export's joiner.

### Starred people, the directory's facet and orders, and notifications

GAP-053 (`PEOPLE-010`, `TODAY-002`) adds no table and no schema change.

- The star is `people.is_starred`, one flag the whole workspace shares. It is
  written only by the people `PersonStarManagement` use case, behind `PUT` and
  `DELETE /api/v1/people/{personId}/star`: an idempotent flag on a sub-resource
  rather than a field of the identity PATCH, which is an optimistic edit that
  needs the person's revision. The use case revalidates the member
  (`people.write`), locks the person inside the workspace, refuses an archived
  person as the avatar and tags do, audits `people.person-starred` or
  `people.person-unstarred`, and leaves the person's `updated_at` alone, so an
  open identity editor stays current.
- The `people-directory` read model gains the starred filter, starred-first, the
  `last-contacted` and `recently-updated` orders, and a tag facet of the view's
  thirty most carried tags. Every order keeps a keyset cursor, the starred state
  is part of the cursor when starred people lead, and a cursor from before the
  current criteria is stale. A directory page is chosen on its sort keys first
  and only its rows are drawn with their avatar and tag preview, which keeps
  every order inside the capacity profile's read budget at the large boundary
  (`tests/integration/people_directory_capacity_postgres_test.ts`).
- A person was last in contact at their newest call, conversation (by its newest
  message), or activity they took part in; a note is no contact, and neither is
  anything still ahead. With none recorded it is the last contact their
  stay-in-touch cadence holds, which an import brings without the history. The
  rule is stated once, in `packages/backend/platform/postgres/last_contact.ts`,
  as one aggregate per person over the workspace's history, and the directory,
  the person's page, and Today all read it there. The architecture check
  measures the tables a read model's own adapters name and not that file, so its
  header names the modules its users declare as sources. The avatar, time zone,
  and important-date reads beside it work the same way.
- A directory row also says what the person does, when they were last in
  contact, their stay-in-touch cadence, and the one nearest thing coming up; a
  first page counts everybody its filters match and everybody due for contact by
  the end of the member's day, whom `reachOut=true` lists. All of it is read for
  the page's own rows alone. `people:read` covers the directory alone, so a
  personal token is answered none of these fields but the total, and its
  `reachOut` is refused. The `last-contacted` order it always had stays, and
  with its cursor still tells when people were last in contact.
- The `notifications` read model answers `GET /api/v1/notifications` through the
  planning transport. Every arm of its feed is addressed to one member of one
  workspace: their own delivered in-app reminder occurrences, their own email
  occurrences that `planning.reminder-failed` recorded, their own
  `export.completed` and `import.committed` events while they still hold a role
  that may run them, and `workspace.member-joined` for members they invited.
  Read state is the product owner's per-member read-through watermark,
  `notificationsReadThrough` in `member_preferences.ui_state`: the read model
  reads it with the `workspaces` rule, and marking read is the `workspaces`
  interface-state use case, which validates it and only moves it forward.
  Workspace-admin-only items, such as a member leaving, are left out.
- The `settings-overview` read model answers `GET /api/v1/settings/overview`
  through the workspaces transport: each setting's current value, in one
  read-only transaction of two statements, and a third for what only owners and
  admins manage, which another member's request never runs. The member's name,
  address, and live sessions come through identity's facade, so the read model
  reads no identity table.

### Request tombstones (MCP-E3)

A create that carries a retry key (`requestId`) derives its record's id from the
workspace and the key (`deterministicId`), locks that id, and returns a record
already stored under it. Journal posts, notes, activities, calls, conversations,
gifts, debts, and recurring debt rules are deleted permanently, so after a
delete nothing is left to find. Schema v16 keeps a tombstone instead:
`crm.request_tombstones`, keyed `(workspace_id, record_id)`, workspace-owned
under forced row-level security, and owned by `governance`, which every module
reaches through the kernel's `RequestTombstones` port
(`shared-kernel/request_tombstone.ts`) as it reaches `audit_events` through
`AuditEventRecorder`.

- Each module's permanent delete of one of the eight kinds writes the record's
  id to the table in the delete's own transaction. Only an id a retry key
  derived (a version-8 UUID, `isRequestDerivedId`) is kept, since a random id is
  never reached by a keyed create.
- A keyed create that finds no row under its derived id asks for the tombstone,
  a point lookup, and answers 409 when it is there: `journal_request_deleted`,
  `interaction_request_deleted`, or `gift_request_deleted`. No create asks the
  audit history any more, so audit retention can be decided on its own.
- A delete and a replayed create cannot leave the record created again. Both
  revalidate their actor first with `FOR NO KEY UPDATE` of the workspace row, so
  they serialize; and independently, the delete removes the row and writes its
  tombstone in one commit while the create reads the row before the tombstone,
  each statement under READ COMMITTED seeing every earlier commit.
- Person merge moves records and person deletion is soft, so neither writes a
  tombstone. A workspace reset or deletion removes the tombstones with the
  records, so after a reset a replayed key creates its record again, and the
  create routes say so. The API role may only read and add tombstones; the
  worker has no privilege on them.

The first implementation milestone must execute the audited baseline against a
supported real PostgreSQL image. It must verify clean apply, teardown or
rollback, catalog introspection, generated-type agreement, and every validation
case required by `AGENTS.md`. Structural review alone is not enough.

## Workspace Isolation

Workspace isolation is a security boundary, not a repository filter convention.

- Resolve the authenticated principal and active workspace before invoking a
  protected use case. A request resolves its session once, on one pooled
  connection without a transaction. That resolution admits the actor it returns,
  so a read use case handed that same actor does not revalidate it, while any
  other actor — built by hand, authenticated by an API token, or kept past the
  admission's 15-second window — is revalidated. A write always revalidates with
  a lock inside its own transaction (AUD-K3). A use case that revalidates this
  way does so before it writes or locks a row of its own. That lock takes the
  actor's account row, then their member row, then the workspace row, so those
  writes meet at the workspace row rather than taking their other rows in
  opposite orders; a member's preference save does the same (MCP-E2). A
  workspace settings save takes the same lock on the actor's member row and the
  workspace row in its adapter, before the settings row (MCP-F2). A member
  change takes the member-administration advisory lock, then the actor's member
  row, then the target's (MCP-F4). All of them take `FOR NO KEY UPDATE`, which
  waits for and blocks every other write of those rows but not the
  `FOR KEY SHARE` an insert's foreign key takes, so a reminder top-up that holds
  the workspace settings `FOR SHARE` can finish inserting occurrences for a
  member whose row such a write holds. A member change reads the members' names
  from identity without a row lock, so it never waits for the account row of a
  member whose write holds that row and waits for their member row.
- A workspace reset or delete holds the owner's account row from its password
  check and its own attempt-budget row. It then takes, before any row of the
  workspace, the workspace's lifecycle advisory lock exclusively, the
  member-administration advisory lock, and every member row in the
  revalidation's mode; only then the workspace row. A write that holds its
  member row is waited for, never left waiting for a reset that will delete that
  row. A member change, leaving, and an account deletion take the
  member-administration lock exclusively, and an invitation's inspection and
  acceptance take it shared, each before it locks any row of the workspace. The
  worker's reminder top-ups and re-channels, and every transaction its two
  shared transaction runners open in a workspace, take the lifecycle lock shared
  as their first statement. The transactions the worker's repositories open
  themselves, such as claiming, leasing, and recording deliveries, withdrawing
  retired lead notices, and completing a lifecycle cleanup, do not. A password
  check, a password reset, and a second sign-in factor lock the account row
  `for no key update`: a reset re-inserts every membership, which needs
  `for key share` on each member's account row, and `for update` would block it
  (MCP-F3).
- Pass typed principal/workspace context explicitly to application services.
- Application services reject unauthorized or cross-workspace identifiers before
  persistence.
- Repositories scope aggregate access by workspace whenever the canonical model
  carries `workspace_id`.
- Strict child/link tables without `workspace_id` are reachable only through a
  verified owning aggregate.
- Never accept `workspace_id` from an untrusted body as authorization evidence.
- Add a negative integration test for every cross-aggregate link and every
  cross-workspace mutation path.

The database enforces the same boundary as defense in depth
([ADR 0008](decisions/0008-database-enforced-workspace-isolation.md), schemas
v14 through v16):

- The API connects as `kinship_app` and the worker as `kinship_worker`; neither
  is a superuser or `BYPASSRLS`. Only the migrate job uses the schema owner.
- Every tenant-to-tenant reference is a composite `(workspace_id, …)` key, and
  link tables carry a denormalized `workspace_id` that defaults from the
  transaction's scope.
- Every table with a `workspace_id` (75 since v16 added `request_tombstones`)
  forces row-level security on
  `workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid`,
  and since v15 (REL-120) the root `workspaces` table does on
  `id = nullif(current_setting('app.workspace_id', true), '')::uuid`: 76 forced
  tables, every workspace-owned table. Single-parent children (`pets`, the
  emotion tags, import entities and reports, member preferences, billing
  subscriptions and items, the weather cache, romantic details) carry their
  parent's `workspace_id` like the link tables. A workspace row is read,
  created, renamed, or deleted only inside its own scope; the narrow roles that
  read `workspaces` before a scope is set each read it through their own policy.
  A new child or link table must carry its own `workspace_id`: the isolation
  suite and `tools/schema/assert_isolation.sql` refuse any reference from an
  unforced table into a tenant table, and any key into `workspaces` that is not
  a forced table's own workspace key, exactly `(workspace_id) → workspaces(id)`.
  A use case passes its actor's workspace as the transaction runner's scope
  (`run(work, { workspaceId })`); the runner sends `begin` and
  `set local app.workspace_id` as one message, so scoping costs no round trip. A
  read model that holds the pool reads through `readWithinWorkspace` or
  `readOnlyWithin`. An unscoped transaction sees no tenant row.
- Paths that span workspaces or run before one is known — session resolution,
  bearer-token and calendar-feed login, invitation acceptance, registration,
  account and workspace lifecycle, the durable budgets, the worker's scans, and
  migrations — use only the narrow means the ADR lists, each a
  `SECURITY DEFINER` function owned by its own non-bypassing role or, for the
  worker, its own scan policies.

It must not replace application authorization or these tests. The negative
cross-aggregate tests are generated from the foreign-key catalog
(`tests/integration/workspace_isolation_postgres_test.ts`), so a new tenant
reference cannot be added without one.

## Time and Partial Dates

- Represent an instant and a calendar date as different types.
- Use Temporal for instants, zones, recurrence calculations, and scheduling.
- Model birthdays and other partial dates with explicit precision and
  components; never coerce an unknown year or day into a JavaScript `Date`.
- Inject a clock into use cases so time-dependent behavior is deterministic in
  tests.
- Persist and compare time according to the canonical schema contract, including
  user/workspace time zones and daylight-saving transitions.

## HTTP Contract

- Expose versioned REST endpoints under `/api/v1`.
- Generate and check in an OpenAPI 3.1 document from transport-boundary schemas.
- Return machine-readable errors using RFC 9457 problem details with stable
  application error codes.
- Use cursor pagination for mutable collections; do not expose storage offsets
  as a durable client contract.
- Generate frontend API types/client from OpenAPI and fail CI on generation
  drift.
- Keep transport DTOs distinct from database rows and domain entities.
- Use idempotency keys for retryable external mutations where duplicates would
  be harmful.

Every `/api/v1` request passes one admission pipeline (AUD-K1). `createApiApp`
installs the request's session resolution once, in front of the legal guard; the
guard and every route read that one memoized resolution, so the
protected-session coordinator is asked at most once per request. The guard reads
it without concealing errors, so a session-store outage refuses the request with
503 instead of passing it as anonymous. The two export links that name their
workspace in the `workspaceId` query parameter install that resolution for the
named workspace, so the guard checks the workspace the route acts in. A route
that reads a session, and every bearer admission, answers a malformed
`X-Workspace-Id` with 400 `workspace_header_invalid`; a malformed value never
reaches the database. A request that carries `Authorization` owes the same
outstanding legal documents as a cookie: once the route authenticates the token
for its scope, the guard's check runs for the token's user and workspace and
answers 403 `legal_acceptance_required`. A route whose body is JSON answers any
other declared media type with 415 `unsupported_media_type`, and shared
validation refuses a NUL character in any parsed value with the route's own 400.
The generated document adds the 400 and 415 answers from one registry rule
(`admissionStatuses`).

Prefer same-origin, `HttpOnly`, `Secure`, appropriately `SameSite` cookies for
browser sessions. Keep API tokens separate and never store browser session
credentials in `localStorage`. Apply CSRF protection to cookie-authenticated
mutations and explicit origin/CORS rules at the gateway and API.

The browser session cookie is `__Host-kinship_session` whenever the configured
public origin is HTTPS, so it is `Secure`, `Path=/`, and host-only, and a
sibling subdomain cannot plant one beside it. A loopback deployment over plain
HTTP cannot set a `Secure` cookie and names it `kinship_session`. Only the
configured name is read, and a request that carries it more than once is
unauthenticated; the answer expires the cookie (AUD-K4, SECA-09). The unprefixed
name is not read over HTTPS even for one release: the upgrade signs every
browser out once, a one-time cost accepted over keeping the cookie a sibling
could plant. Sign-out always answers 200 and expires the cookie, even when its
session is already over (SECA-07); only an outage that leaves a live session
live refuses with 503. Revoking a session id that is not the actor's own answers
404, the same as an unknown id (SECT-06).

Session lifetime (REL-136, REL-139). Sign-in and the second-factor step take a
`remember` flag, which the sign-in form offers as "Keep me signed in on this
device", checked by default. Without it a session is exactly what it always was:
`user_sessions.expires_at` is 12 hours after creation and never moves. With it
the session is created for 14 days and every resolution that finds it valid
slides `expires_at` to `min(now + 14 days, created_at + 30 days)`. The slide
rides the existing `last_seen_at` presence write (at most once a minute, so no
write is added per request) and is only written when it would move the expiry by
an hour or more, so a busy session writes its expiry about once an hour. A
resolution that moved the expiry reports `renewed`, and the HTTP kit re-issues
the same session cookie with the new `Max-Age` unless the response sets the
cookie itself. No schema change and no stored flag: a session is _remembered_
exactly when `expires_at - created_at > 12 hours`, which holds for the life of
the row because a non-remembered expiry never moves and a remembered one only
moves later from a 14-day start. An expired or revoked session is never revived
by a late slide (the update repeats the `expires_at > now` and
`revoked_at is
null` guards). Verified-entry rows are 10-minute handoffs and
never slide; the sessions invitation acceptance and registration mint (through
`establishSession`) are always the 12-hour kind. The pending second-factor
challenge lives 15 minutes (REL-139) in its row, its cookie, and the invitation
challenge cookie, all from `MFA_CHALLENGE_SECONDS`. Prior audit decisions on
this surface are unchanged: presence is still recorded at most once a minute
without locking the session (AUD-K2), and revocation is still decided by the
resolution predicate on every request.

Step-up re-authentication (REL-137). A session counts as having just
authenticated for three hours after `user_sessions.created_at`; sliding never
extends it. The resolution reports `session.recentlyAuthenticated` (decided by
the coordinator's clock) and the session bootstrap exposes
`recentlyAuthenticatedUntil`. The sensitive actions are creating an API token,
exporting workspace data, leaving a workspace, deleting the personal identity,
and resetting or deleting a workspace. Inside the grace they need no password.
Past it they carry the current password: the HTTP kit's
`requireRecentAuthentication` (token creation and export) calls
`protectedSessions.reauthenticate`, which reserves from the same durable
password attempt budget as every other password check, verifies through
identity's `verifyPassword`, records a refusal in the authentication audit, and
rotates the session in the same transaction that clears the throttle
(`rotateSession`: lock the live row, revoke it, insert a new one created now in
the same remembered mode). The two lifecycle use cases keep verifying and
auditing their own password, as they always have; the transport only tells them
whether the grace holds and, for a leave that keeps the session, rotates it
afterwards. A refusal is `403 reauthentication_required` (never `401`, which
stays "your session ended"), a throttled password is `429` with `Retry-After`,
and a session that ended meanwhile is `401 session_invalid`. Every one of these
routes is session-only in the route registry, so a personal API token cannot
satisfy or bypass the rule. Changing the password, the email address, two-factor
factors, and recovery codes are in the same category but have no routes yet;
they adopt the same guard when they are built (changing the password keeps
requiring the current password every time). A successful `reauthenticate`
records the same authentication audit event a sign-in does, beside the failure
events. The lifecycle routes verify in their own use case and write their own
lifecycle audit rows, and the rotation that may follow a leave writes none of
its own. An action that ends the browser's session (reset or deleting a
workspace, deleting the identity, a leave that signs out) does not rotate: the
cookie is cleared and signing in again starts a fresh grace.

The calendar feed (GAP-052, `INTEGRATION-002`) is the one read whose credential
travels in its path, because a calendar application cannot send a header:
`GET /api/v1/calendar-feeds/{secret}.ics`. The secret is an `api-access` token
row scoped `calendar.read`, spelled `kin_cal_…` so the personal-token parser
refuses it; the route reads no session or cookie, answers 404 for every refusal,
and is logged only as its route pattern by the API and as `/api/v1/*` by the
gateway. The `calendar-feed` read model reads the events, and `integrations`
writes them as iCalendar. The feed is a personal setting, managed from
`settings.preferences` beside reminder delivery, never from the admin-only
`settings.integrations` page.

The feed's strong entity tag is computed before any event is read (BEQ-14). The
read model's cheap revision is one aggregate statement over exactly the rows the
feed publishes, with the member's today and the workspace's name. For each row
set it takes the count, the latest `updated_at` among every row an event is
drawn from (occurrence, reminder, and person; date and person), and an
order-independent checksum: the sum of a 64-bit hash of each such row's id and
`updated_at`. The tag hashes that revision with the public origin and the
rendering's format version. A poll whose `If-None-Match` holds the tag answers
304 after the token check, the member's standing, and that one statement,
without reading, rendering, or hashing the events. A row joining or leaving the
published set, as when one person is archived and another restored, and a row
rewritten with any different `updated_at`, older ones from a Monica import
included, change the checksum even when the count and latest change stay the
same. A write that changes a published row without changing its `updated_at` is
seen only at the next change or the next day. Responses are
`private, max-age=300`.

Browser caching follows decision D3 of the 2026-11-07 audit remediation: avatars
only.

- An avatar's bytes carry `Cache-Control: private, max-age=86400, immutable`.
  They are served by `GET /api/v1/people/{personId}/files/{fileId}/content` for
  a file of kind `avatar`. The URL names the file id, a stored file's bytes
  never change under its id, and a new image is a new file id, so the browser
  may reuse it across pages without revalidating. `private` keeps it out of
  shared caches.
- Every JSON read and every other download, including photos, documents, vCards,
  and exports, stays `Cache-Control: private, no-store`. These carry personal
  data that must not persist in a shared computer's disk cache. JSON carries no
  `ETag`: a validator would require the browser to store the body.
- The gateway passes the API's `Cache-Control` through unchanged and adds the
  one `X-Content-Type-Options: nosniff` to every response, downloads included.
  The API therefore emits no `nosniff` of its own (SECA-13).

### The token API

Personal API tokens (`kin_pat_…`) are issued, listed, and revoked only by active
workspace owners and administrators (`api-tokens.manage`), each with an optional
expiry and one or more distinct grants from the closed vocabulary in
`packages/backend/modules/api-access/domain/token_rules.ts`, which the contract
publishes as `apiTokenScope`. The secret is shown once and only its verifier is
stored. A token is bound to one workspace and acts as its issuer's current
membership and role: suspending the issuer or their leaving revokes their
tokens, and a demoted issuer's token keeps working at the new role until an
owner or administrator revokes it.

A route accepts a token exactly when its route descriptor names the one grant it
requires as `tokenScope` (MCP-A1,
[ADR 0009](decisions/0009-mcp-endpoint-over-the-token-api.md)). The registry
refuses to load when a route admits `kinship_api_token` without naming a grant
of the vocabulary, or names one without admitting a token. The any-token
operations, listed by operation id as `ANY_TOKEN_OPERATIONS` in
`packages/contracts/routes/mod.ts`, are the exception: `GET /api/v1/me`
(`getTokenContext`) and `POST /api/v1/mcp` (`mcp`) accept any valid token
without a grant and are token-only. Handlers obtain their actor from
`scopedRouteActor(descriptor, …)` in `packages/http-kit`, which reads the grant
from the descriptor when the route mounts, so the enforced grant, the operation
prose, and the published `x-kinship-token-scope` extension cannot disagree.
OpenAPI uses empty scope arrays for the HTTP bearer scheme, because personal
tokens are not OAuth credentials. Every module's route factory receives the one
personal-token authority from `apps/api/composition.ts`.

Grants are independent: none implies another, and a write grant does not include
reading. The registry is the authority for which routes each grant admits; by
area they are:

| Area                | Grants                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| People              | `people:read` (directory and tag lookups), `people:profile:read`, `people:write`, `people:delete`, `people:merge` |
| Relationships       | `relationships:read`, `relationships:write`                                                                       |
| Interactions        | `interactions:read`, `interactions:create`, `interactions:write`                                                  |
| Tasks and reminders | `tasks:read`, `tasks:create`, `tasks:write`, `reminders:read`, `reminders:write`                                  |
| Journal             | `journal:read`, `journal:write`                                                                                   |
| Gifts and debts     | `gifts:read`, `gifts:write`                                                                                       |
| Files               | `files:read`, `files:write`                                                                                       |
| Search and Today    | `search:read`, `today:read`                                                                                       |
| Vocabularies        | `vocabularies:read`, `vocabularies:write`                                                                         |

`people:profile:read` covers minimal identity, profile facts with their lookup
options, important dates, and life events; profile-fact, important-date, and
life-event writes are `people:write`. `interactions:create` records notes,
activities, calls, and conversations and reads their capture options, but reads,
edits, and deletes no historic content; `interactions:write` edits and deletes
them. Two read grants are composite and say so in the token form: `search:read`
returns people and matching notes, activities, journal posts, and tasks, and
`today:read` returns every Today region, whatever other grants the token holds,
except that its recent activity lists notes and activities only: the calls and
conversations a session sees there need `interactions:read` on their own route.
`people:delete` and `people:merge` are destructive grants of their own that
`people:write` never implies, and neither "Read everything" nor "Read and change
almost everything" ticks them or the administrative `vocabularies:write`. Upload
and download of a person's files accept `files:write` and `files:read` over
REST.

A token reaches the same public application facades a session does, so every use
case still decides role, current membership, workspace and parent boundaries,
archived-person and hidden-section rules, cursor bounds, revisions, and retry
keys. Retry-safe creates (tasks, interactions, reminders, stay-in-touch
cadences, people, journal posts, gifts, debts, and recurring debts) keep their
`requestId` replay and conflict rules, and updates and deletes keep their
revision checks. Role rules such as the owner/admin-only vocabulary reads and
changes stay in the use case, so a token is refused what its issuer's role is
refused.

Any `Authorization` header commits a request to token admission. Invalid,
expired, revoked, wrong-workspace, and wrong-grant credentials never fall back
to, or resolve, a valid session cookie; without the header, browser-session
admission applies. Tokens revalidate the bound user's active membership and an
optional `X-Workspace-Id`, which answers 401 when it names another workspace.
Bearer writes need neither Cookie nor Origin, while cookie writes still require
the exact configured public Origin. Routes whose cookie requests are answered in
a fixed order (a foreign Origin, then a malformed header or input, then the
session) keep it through the HTTP kit's cookie-only origin check or its
`routeAdmission` gate (files, gifts, journal, vocabularies), which admits or
refuses a bearer before its body is read.

A token-authenticated request carries the token's id on its actor's correlation
beside the request id, and every audit event it writes stores it as
`payload.apiTokenId`. Only the token admission sets it, so a cookie-admitted
change names no token, and a module payload can neither set nor overwrite it.
Audit history treats it as operational correlation and never shows it.

`GET /api/v1/me` (`getTokenContext`) answers any valid personal token with the
token's id, name, grants, and expiry and the workspace, member, and role it acts
as. It applies every other token check — revoked, expired, bound workspace,
current membership, secret — records the use, runs the legal guard, and never
reads a session cookie. A calendar feed's secret is never accepted there, even
under the personal prefix.

Identity, sessions, security, the member's own profile and preferences, the
settings overview, legal acceptance, members and invitations, workspace settings
other than the personalization vocabularies, personal and workspace lifecycle,
API token management, calendar feed settings, DAV, imports and exports, audit
history, notifications, storage settings, the aggregate person reads
(`getPerson`, the person timeline, and `recordPersonView`),
`createRelatedPersonRelationship` (which would need two grants), avatar writes,
and `acknowledgeReminderOccurrence` keep session admission;
[`authorization-matrix.yaml`](authorization-matrix.yaml) states the same rules
as invariants.

The public reference at `/docs/api` is static and available without an account.
Its operation catalog and `/docs/api/openapi.json` download consume the
generated bearer-only projection `packages/contracts/openapi/external.json`, so
enabling a route for tokens publishes it there with its required grant.
Generation filters executable security metadata, retains complete referenced
schemas and their refinements, and removes the browser-only Origin parameter
from that projection. The internal OpenAPI and generated application client
remain the full surface authority. Cookie writes retain their Origin protection.

### The MCP endpoint

`POST /api/v1/mcp`
([ADR 0009](decisions/0009-mcp-endpoint-over-the-token-api.md)) is a delivery
adapter over the token API in the `api` process: an ordinary registered route
under `/api/v1/`, with no container, public entry point, or gateway location of
its own. Its machinery is `packages/mcp-kit/` on `@modelcontextprotocol/server`,
which only that kit imports and only `apps/api/composition.ts` mounts.

- **Admission.** The endpoint refuses a present `Origin` other than the
  configured public web origin with 403, then introspects the bearer token as
  `GET /api/v1/me` does, legal guard included. A missing or refused token
  answers 401 with `WWW-Authenticate: Bearer`. It never reads a cookie, and it
  strips `Authorization` and `Cookie` from what it hands the protocol library.
- **Statelessness.** Every request builds a fresh server for one caller and
  answers one JSON-RPC message with one JSON body, for 2025-era clients (an
  `initialize` handshake, no session id) and 2026-07-28 clients (a per-request
  protocol envelope) alike. There is no session, registry, or server-initiated
  stream: `subscriptions/listen` is refused, and `GET`, `DELETE`, and every
  other method answer 405. It therefore fits the gateway's existing buffering
  and timeouts.
- **The tool catalog is contract data.** Tools are declared with `defineTool` in
  `packages/contracts/tools/`, one file per area, beside the route descriptors
  they call. A tool names one token-enabled JSON route; it may fix part of the
  route's input (one tool per interaction kind or vocabulary section), send one
  argument as a second request member, omit an optional body member, and let the
  server mint a `requestId` the agent left out. `collectTools` refuses two tools
  under one name and a tool whose route the API does not register. The
  completeness rule (`uncoveredTokenRoutes`) requires every token-enabled or
  any-token route to be a tool or a `TOOL_EXCLUSIONS` entry with a written
  reason; the exclusions are the endpoint itself and the binary file upload and
  download. The contract build writes the catalog, with the server instructions,
  to `packages/contracts/mcp/tools.json`, which `contracts:check` keeps current
  and `/docs/mcp` renders.
- **Scope filtering.** A server registers only the tools whose grant the token
  holds, plus the any-token `get_context`, so a tool outside the token's grants
  is neither listed nor callable by name. Role and section rules are still
  decided by the route when the tool is called.
- **A tool call is an in-process request.** The protocol library checks the
  arguments against the tool's contract schema without transforming them. The
  call then becomes the route's request: its method and path with each path
  argument encoded, the query arguments, the flattened JSON body, the caller's
  bearer token, the request id, and the client address, and never a cookie or an
  `Origin`. The composition root dispatches it to the same Hono application, so
  scope, role, membership, workspace isolation, the legal guard, validation,
  revisions, retry keys, and audit all run on the route's one path, and the
  endpoint holds no authorization logic and calls no module facade. A JSON
  success is the tool's structured content and the same JSON as text; an RFC
  9457 problem is an error result naming its code, detail, status, and field
  messages; a route that cannot be reached is an error result telling the agent
  to check whether the call took effect.
- **Costs.** A tool call authenticates the token twice, once at the endpoint and
  once at the route, and the request log shows two lines under one request id.
  One MCP request performs at most one route call.
- **What is excluded.** Every session-only route of the token API is outside the
  catalog because it is not token-enabled. Binary bodies are not tools: file
  upload and download stay REST-only and are named exclusions. OAuth,
  member-issued tokens, per-token rate limits, and a separate MCP process each
  need a new decision; a second authorization path is not allowed.

## Pagination

Every list endpoint pages the same way, so a client learns the rule once.
`packages/contracts/schemas/shared.ts` publishes the query as `pageQuery`, and a
list that carries extra filters extends it rather than restating the bounds.

- **Request.** `limit` is an integer between 1 and 50 and defaults to 20; a page
  smaller than 20 keeps its own smaller default. `cursor` is an opaque string of
  at most 2,000 characters. Neither is required, and a first page asks for
  neither. An endpoint that pages two independent collections in one answer
  names one cursor per collection (`giftCursor` and `debtCursor`) and shares the
  one `limit`.
- **Response.** A page answers with its items and, when more rows exist,
  `nextCursor` — one `next…Cursor` per paged collection. The member is absent
  when the page is the last one, so "is there more" is a property of the body
  rather than something a client infers from a full page. The page is produced
  by reading `limit + 1` rows in the adapter and serving `limit` of them, never
  by a second `count(*)`.
- **Order.** A paged listing orders by a stable key pair whose last component is
  the row identifier — `updated_at desc, id`, `created_at, id`, and so on — so
  the anchor names exactly one row and a page boundary cannot drop or repeat a
  row when a neighbour changes.
- **Cursors.** A cursor carries the keyset anchor it resumes from and the
  question it was minted for, never an offset, and it is encoded with the
  shared-kernel codec in `packages/backend/shared-kernel/pagination.ts`. Each
  module owns its own codec in `<module>/domain/cursors.ts`, because minting and
  reading one is arithmetic over the anchor rather than a database concern. The
  workspace, and the person where the listing hangs off one, are part of the
  encoded body and re-checked on the way in, so a cursor replayed against
  another tenant's listing is refused rather than answered. A listing whose
  filters travel inside the cursor signs it, because a forged body would widen
  the query; a listing whose anchor is re-validated against rows the caller may
  already see needs only the opaque encoding.
- **Refusal.** Decoding never throws. A malformed, foreign, or stale cursor is a
  rejected request: the surface answers `400` with its own `*_query_invalid`
  code unless it already distinguishes staleness, in which case it keeps that
  answer (tasks answer `409 task_cursor_stale`, relationship listings answer
  their own `stale-cursor` problem). Every paged endpoint therefore documents a
  `400`.

## Response and Timestamp Conventions

- A read answers `{ …collection, status: "ready" }` and a write answers
  `{ …subject, status: "created" | "saved" | "unchanged" | … }`. `status` is a
  literal the document publishes, so a client branches on it rather than on a
  status code.
- Every transport shape is closed (`additionalProperties: false`) and every
  array is bounded by the page size it can hold.
- Timestamps crossing the boundary are ISO 8601 in UTC, produced by the use case
  that owns the value. A route never formats one: it passes through what the use
  case returned. Adapters render `timestamptz` with
  `packages/backend/platform/postgres/timestamps.ts` so the precision is the
  column's, not the driver's.
- A calendar date stays a `YYYY-MM-DD` string and is never widened into an
  instant.

## Background Work

The worker calls the same public application use cases as HTTP adapters. It does
not bypass authorization/invariants by writing tables directly.

- Use database-backed claiming and locking for work already representable by the
  canonical schema.
- Make handlers idempotent and safe to retry.
- Store attempt/outcome observability according to the canonical contract.
- Coordinate multiple workers explicitly and test duplicate delivery, process
  death, and lease expiry.
- Do not treat in-memory events as durable delivery.
- Do not repurpose `scheduled_job_runs` as a job queue.

If reliable publication between modules or external systems requires a
transactional outbox, design it as a synchronized next schema version before
implementation.

## Files and External Effects

Store file metadata and authorization in PostgreSQL and file bytes behind an
object-storage port. Development and tests use the pinned RustFS server;
production may use RustFS or another compatible S3 implementation. Uploads
require size/type limits, generated object names, malware-scanning integration
points, and tests for missing or quarantined objects.

A person's avatar image (GAP-045, `PEOPLE-007`) is a files-owned `avatar`-kind
file that the `people` module links from `person_avatars`. Two rules set it
apart from the documents and photos of `FILES-001`:

- Opening an avatar image is not audited. Every other person-file read records
  `files.file-read`, but an avatar is drawn on every row a person appears in, so
  recording each draw would bury the reads that mean something (`recordsReads`
  in `files/domain/file_rules.ts`). Changes to an avatar are still audited by
  `people` as `people.avatar-updated` or `people.avatar-removed`.
- Only the avatar route removes an avatar image (REL-056). The generic person
  file removal answers an avatar-kind file as not found, as the file listing
  omits it. Once `people` stops drawing an image (a replaced or removed avatar,
  a replacement that could not be linked, the duplicate's image a merge did not
  keep) or on removing the avatar (every image held in quarantine for the
  person), it calls the files facade's avatar discard after its own transaction
  commits. A discard is cleanup, not a member request: it does not depend on the
  person being active or the member still being a member, and it is bounded by
  the actor's workspace and the person alone. It records `files.file-removed`
  for each image and is best effort, so a failure never undoes the people-side
  change.

Email, webhooks, OAuth, AI providers, geocoding, and similar services are ports.
Each adapter has timeouts, bounded retries, redacted structured logs, and
deterministic fakes for tests. No domain code calls vendor SDKs directly.

## Architectural Enforcement

The intended dependency graph must be machine-enforced, not left to review
memory. The quality strategy requires:

- validation of `module-boundaries.yaml` against its JSON Schema;
- proof that every canonical table has exactly one module owner;
- a Deno lint plugin for forbidden imports and layer-only APIs;
- a dependency-graph test for cycles and illegal module edges;
- lint rules preventing framework, environment, filesystem, network, and
  database imports in domain code;
- tests that instantiate use cases with in-memory/fake ports;
- an explicit allowlist for cross-module read models;
- ownership rules for schema-backed modules and generated contracts.

Any exception needs a narrow documented rule and a regression test. Broad
disables are architecture changes.
