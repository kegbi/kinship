/**
 * PostgreSQL scaffolding the integration suites share (GAP-035).
 *
 * `deno task test:integration` provisions one disposable PostgreSQL server
 * around the suites, and each file gets a database of its own on it. These
 * helpers own the steps each file used to hand-roll: opening a quiet
 * Postgres.js pool, resetting the identity tables a file starts from, and
 * seeding a workspace whose membership a test can revoke mid-flight.
 */

import postgres from "postgres";

export type Sql = postgres.Sql;

/**
 * This file's own database: a copy of the migrated one, which takes a few
 * hundredths of a second. No suite meets the rows of another, so files run
 * side by side and in any order. Each test file loads its own instance of this
 * module, and the copies go away with the server. Without an admin URL — a
 * database a developer points the suite at by hand — that database is used.
 */
const ownDatabase = await copyMigratedDatabase();

async function copyMigratedDatabase(): Promise<string | undefined> {
  const migrated = Deno.env.get("DATABASE_ADMIN_URL");
  if (!migrated) return undefined;
  const maintenance = new URL(migrated);
  const template = maintenance.pathname.slice(1);
  const name = `${template}_${crypto.randomUUID().replaceAll("-", "")}`;
  // PostgreSQL copies only a database that nothing is connected to.
  maintenance.pathname = "/postgres";
  const admin = postgres(maintenance.toString(), { max: 1 });
  try {
    await admin.unsafe(`create database ${name} template ${template}`);
  } finally {
    await admin.end();
  }
  return name;
}

function databaseUrl(variable: string): string | undefined {
  const value = Deno.env.get(variable);
  if (!value || !ownDatabase) return value;
  const url = new URL(value);
  url.pathname = `/${ownDatabase}`;
  return url.toString();
}

/** This file's database, as the role the API connects with. */
export function requireDatabaseUrl(): string {
  const url = databaseUrl("DATABASE_URL");
  if (!url) throw new Error("DATABASE_URL is required for integration tests");
  return url;
}

/**
 * The server's superuser, which fixtures seed and inspect as. Schema v14
 * forces row-level security on every tenant table (ADR 0008), and the suites
 * compose the API as `kinship_app` through `DATABASE_URL`, so a fixture that
 * writes rows directly needs a role the policies do not bind.
 */
export function requireAdminDatabaseUrl(): string {
  return databaseUrl("DATABASE_ADMIN_URL") ?? requireDatabaseUrl();
}

/** The worker's own role, which the worker suites compose the worker as. */
export function requireWorkerDatabaseUrl(): string {
  return databaseUrl("DATABASE_WORKER_URL") ?? requireDatabaseUrl();
}

/**
 * A Postgres.js pool that keeps server notices out of the test output.
 *
 * It is the fixture pool: asked for the suite's application URL, it connects
 * as the project's superuser instead, so fixtures seed and assert across every
 * workspace while the composed API still runs as the application role.
 */
export function openSql(
  target: string,
  options: { readonly max?: number; readonly prepare?: boolean } = {},
): Sql {
  const url = target === databaseUrl("DATABASE_URL")
    ? requireAdminDatabaseUrl()
    : target;
  return postgres(url, {
    // Fixtures write values as the application pool does (REL-135).
    infer: true,
    max: options.max ?? 2,
    onnotice: () => undefined,
    ...(options.prepare === undefined ? {} : { prepare: options.prepare }),
  });
}

/** The roots whose cascade clears every identity, workspace, and audit row. */
export const IDENTITY_TABLES = [
  "crm.users",
  "crm.workspaces",
  "crm.audit_events",
] as const;

/** Empties the named tables, restarting identities and cascading. */
export async function truncate(
  sql: Sql,
  tables: readonly string[],
): Promise<void> {
  await sql`truncate table ${sql(tables)} restart identity cascade`;
}

/**
 * Returns the database to a clean slate: the identity roots, plus any table a
 * file needs cleared that no identity root cascades to.
 */
export async function resetDatabase(
  sql: Sql,
  extra: readonly string[] = [],
): Promise<void> {
  await truncate(sql, [...IDENTITY_TABLES, ...extra]);
}

export interface RevocableActor {
  readonly memberId: string;
  readonly personId: string;
  readonly userId: string;
  readonly workspaceId: string;
}

export interface RevocableActorOptions<Role extends string> {
  /** The user's first name. */
  readonly firstName?: string;
  /** The seeded person's given name. */
  readonly personName?: string;
  readonly role?: Role;
  /** The workspace's name; the actor's name when omitted. */
  readonly workspaceName?: string;
}

/**
 * A workspace whose only member can be revoked mid-test (GAP-009). The rows
 * are written directly so a use case is exercised without the session layer
 * refusing first.
 */
export async function revocableActor<Role extends string = "owner">(
  sql: Sql,
  name: string,
  options: RevocableActorOptions<Role> = {},
): Promise<RevocableActor & { readonly role: Role }> {
  const role = options.role ?? "owner" as Role;
  const userId = crypto.randomUUID();
  const workspaceId = crypto.randomUUID();
  const memberId = crypto.randomUUID();
  const personId = crypto.randomUUID();
  await sql.begin(async (transaction) => {
    await transaction`
      insert into crm.users (id, email, first_name, status)
      values (
        ${userId}, ${`${name}@example.test`},
        ${options.firstName ?? "Revocable"}, 'active'
      )
    `;
    await transaction`
      insert into crm.workspaces (id, name, status, created_by_user_id)
      values (
        ${workspaceId}, ${options.workspaceName ?? name}, 'active', ${userId}
      )
    `;
    await transaction`
      insert into crm.workspace_members (
        id, workspace_id, user_id, role, status, joined_at
      ) values (${memberId}, ${workspaceId}, ${userId}, ${role}, 'active', now())
    `;
    await transaction`
      insert into crm.people (id, workspace_id, created_by_member_id, given_name)
      values (
        ${personId}, ${workspaceId}, ${memberId},
        ${options.personName ?? "Revocation subject"}
      )
    `;
  });
  return { memberId, personId, role, userId, workspaceId };
}

/** The lists a new workspace starts with. */
const STARTING_LIST_TABLES = [
  "crm.activity_types",
  "crm.contact_labels",
  "crm.contact_method_types",
  "crm.gender_options",
  "crm.life_event_types",
  "crm.reminder_rules",
] as const;

/**
 * Takes away the lists a new workspace starts with, for a test that states its
 * own entries or needs none. The next read that offers a list fills it again
 * if it is still empty.
 */
export async function clearStartingLists(
  sql: Sql,
  workspaceId: string,
): Promise<void> {
  for (const table of STARTING_LIST_TABLES) {
    await sql`
      delete from ${sql(table)} where workspace_id = ${workspaceId}::uuid
    `;
  }
}

/** Ends a membership the way leaving a workspace does. */
export async function revokeMembership(
  sql: Sql,
  memberId: string,
): Promise<void> {
  await sql`
    update crm.workspace_members set status = 'left', left_at = now()
    where id = ${memberId}
  `;
}

/**
 * Adds an active membership for an existing user, with the preferences row
 * registration would have created.
 */
export async function addMembership(
  sql: Sql,
  userId: string,
  workspaceId: string,
  role: "admin" | "member" | "owner",
  status: "active" | "suspended" = "active",
): Promise<string> {
  const memberId = crypto.randomUUID();
  await sql`
    insert into crm.workspace_members (
      id, workspace_id, user_id, role, status, joined_at, created_at, updated_at
    ) values (
      ${memberId}, ${workspaceId}, ${userId}, ${role}, ${status},
      now(), now(), now()
    )
  `;
  await sql`
    insert into crm.member_preferences (member_id, workspace_id)
    values (${memberId}, ${workspaceId})
  `;
  return memberId;
}

/**
 * Asserts that the database itself refuses `write`, a row that would reference
 * another workspace's row (schema v14, ADR 0008): every tenant reference is a
 * composite `(workspace_id, …)` key, so even the superuser cannot store such a
 * bridge. Suites that used to seed one to prove the application ignores it
 * assert this instead, and the projection checks that follow keep working on
 * the rows that can exist.
 */
export async function assertCrossWorkspaceRefused(
  write: () => Promise<unknown>,
  what: string,
): Promise<void> {
  let code: string | undefined;
  try {
    await write();
  } catch (error) {
    code = (error as { readonly code?: string }).code;
  }
  if (code !== "23503") {
    throw new Error(
      `${what} was not refused as a cross-workspace reference (${
        code ?? "stored"
      })`,
    );
  }
}

/**
 * The backend another session waits behind, polled from the catalog rather
 * than guessed from a delay: the first one `blocker` blocks that is not in
 * `except`.
 */
export async function waitingBehind(
  sql: Sql,
  blocker: number,
  except: readonly number[] = [],
): Promise<number> {
  for (let attempt = 0; attempt < 500; attempt++) {
    const [row] = await sql<{ readonly pid: number }[]>`
      select pid from pg_stat_activity
      where ${blocker}::int = any(pg_blocking_pids(pid))
        and not (pid = any(${[...except]}::int[]))
      order by pid limit 1
    `;
    if (row) return row.pid;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`no session waited behind backend ${blocker}`);
}

/** A session that holds rows until it is released. */
export interface HeldRows {
  /** Its backend, for `waitingBehind`. */
  readonly pid: number;
  /** Ends its transaction and closes it; calling it again does nothing. */
  release(): Promise<void>;
}

/**
 * A third session that takes whatever `lock` locks in an open transaction and
 * holds it until `release`, so a test can stop another transaction at that
 * row and start the next one only once the first is provably waiting there.
 */
export async function holdRows(
  databaseUrl: string,
  lock: (transaction: postgres.TransactionSql) => Promise<unknown>,
): Promise<HeldRows> {
  const holder = openSql(databaseUrl, { max: 1 });
  let resolveRelease!: () => void;
  const released = new Promise<void>((resolve) => resolveRelease = resolve);
  let resolveHeld!: (pid: number) => void;
  const held = new Promise<number>((resolve) => resolveHeld = resolve);
  const done = holder.begin(async (transaction) => {
    const [backend] = await transaction<{ readonly pid: number }[]>`
      select pg_backend_pid() as pid
    `;
    await lock(transaction);
    resolveHeld(backend!.pid);
    await released;
  });
  let ended: Promise<void> | undefined;
  const release = () =>
    ended ??= (async () => {
      resolveRelease();
      await done.catch(() => undefined);
      await holder.end();
    })();
  try {
    const pid = await Promise.race([
      held,
      done.then((): never => {
        throw new Error("the holding session ended before it held the rows");
      }),
    ]);
    return { pid, release };
  } catch (error) {
    await release();
    throw error;
  }
}
