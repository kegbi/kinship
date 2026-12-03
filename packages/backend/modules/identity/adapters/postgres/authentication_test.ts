import {
  type CompiledQuery,
  type DatabaseConnection,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  type QueryResult,
} from "kysely";
import { assertEquals } from "../../../../testing/assert.ts";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";
import type { PasswordHasher } from "../../ports/security.ts";
import type { SecureTokenService } from "../crypto/secure_tokens.ts";
import type { AesGcmMfaSecretBox } from "../crypto/totp.ts";
import { PostgresIdentityAuthentication } from "./authentication.ts";

const NIL = "00000000-0000-0000-0000-000000000000";

/** The user id each audit lookup bound, read from the compiled queries. */
async function boundUserIds(subjects: readonly string[]): Promise<string[]> {
  const queries: CompiledQuery[] = [];
  class Driver extends DummyDriver {
    override async acquireConnection(): Promise<DatabaseConnection> {
      const connection = await super.acquireConnection();
      return {
        ...connection,
        streamQuery: connection.streamQuery.bind(connection),
        executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
          queries.push(query);
          return Promise.resolve({ rows: [] as R[] });
        },
      };
    }
  }
  const database = new Kysely<ApplicationDatabase>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new Driver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  const hasher = {
    hash: () => Promise.resolve("hash"),
  } as unknown as PasswordHasher;
  const authentication = new PostgresIdentityAuthentication(
    database,
    hasher,
    {} as SecureTokenService,
    {} as AesGcmMfaSecretBox,
    { now: () => new Date("2026-11-22T00:00:00.000Z") },
    { create: () => crypto.randomUUID() },
  );
  for (const subject of subjects) {
    await authentication.resolveAuthenticationAuditUser({
      scope: "mfa",
      subject,
    });
  }
  return queries.map((query) =>
    String(
      query.parameters.find((parameter) =>
        typeof parameter === "string" && /^[0-9a-f-]{36}$/i.test(parameter)
      ),
    )
  );
}

Deno.test("[MCP-R3] an MFA audit subject of any UUID version names its user", async () => {
  const random = "6f1c8f0e-2b1a-4c3d-9e8f-0a1b2c3d4e5f";
  const derived = "8e5213b9-8cee-8024-8aed-45319d1b7d1b";
  const timeOrdered = "017f22e2-79b0-7cc3-98c4-dc0c0c07398f";
  assertEquals(
    await boundUserIds([
      `user:${random}`,
      `user:${derived}`,
      `user:${timeOrdered}`,
      "user:not-a-uuid",
      `user:${NIL}`,
    ]),
    [random, derived, timeOrdered, NIL, NIL],
    "a well-formed id is looked up and anything else matches nobody",
  );
});

const DAY = 24 * 60 * 60_000;
const HOUR = 60 * 60_000;
const NOW = new Date("2026-12-10T12:00:00.000Z");

/**
 * An authentication adapter over a driver that records every statement and
 * answers each with whatever `answer` returns for its text.
 */
function recorded(
  answer: (sql: string) => Record<string, unknown>[],
  now: Date = NOW,
  verify: PasswordHasher["verify"] = () => Promise.resolve(true),
) {
  const queries: CompiledQuery[] = [];
  class Driver extends DummyDriver {
    override async acquireConnection(): Promise<DatabaseConnection> {
      const connection = await super.acquireConnection();
      return {
        ...connection,
        streamQuery: connection.streamQuery.bind(connection),
        executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
          queries.push(query);
          return Promise.resolve({ rows: answer(query.sql) as R[] });
        },
      };
    }
  }
  const database = new Kysely<ApplicationDatabase>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new Driver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  const authentication = new PostgresIdentityAuthentication(
    database,
    {
      hash: () => Promise.resolve("hash"),
      verify,
    } as unknown as PasswordHasher,
    {
      create: () => Promise.resolve({ raw: "raw-token" }),
      hash: (value: string) => Promise.resolve(`hash(${value})`),
    } as unknown as SecureTokenService,
    {} as AesGcmMfaSecretBox,
    { now: () => now },
    { create: () => "00000000-0000-4000-8000-000000000001" },
  );
  return { authentication, database, queries };
}

async function issued(remember: boolean | undefined) {
  const { authentication, database, queries } = recorded((sql) =>
    sql.includes("insert into crm.user_sessions")
      ? [{ id: "session" }]
      : sql.includes("select password_changed_at")
      ? [{ password_changed_at: null }]
      : []
  );
  const session = await authentication.issueSession({
    ...(remember === undefined ? {} : { remember }),
    transaction: { opaque: database },
    userId: "00000000-0000-4000-8000-0000000000aa",
  });
  const insert = queries.find((query) =>
    query.sql.includes("insert into crm.user_sessions")
  );
  return { insert, session };
}

Deno.test("[REL-136] a session is created for twelve hours unless the device is remembered", async () => {
  for (const remember of [undefined, false]) {
    const { insert, session } = await issued(remember);
    assertEquals(session.expiresAt, new Date(NOW.getTime() + 12 * HOUR));
    assertEquals(
      insert?.parameters.some((value) =>
        value instanceof Date &&
        value.getTime() === NOW.getTime() + 12 * HOUR
      ),
      true,
      "the row is written with the same expiry",
    );
  }
  const { insert, session } = await issued(true);
  assertEquals(session.expiresAt, new Date(NOW.getTime() + 14 * DAY));
  assertEquals(
    insert?.parameters.some((value) =>
      value instanceof Date && value.getTime() === NOW.getTime() + 14 * DAY
    ),
    true,
  );
});

/** What resolving a session reads, then how the follow-up write answers. */
async function resolved(
  row: {
    readonly createdAt: Date;
    readonly expiresAt: Date;
    readonly presenceStale: boolean;
  },
  updateRows: Record<string, unknown>[] = [{ id: "session" }],
) {
  const { authentication, queries } = recorded((sql) =>
    sql.includes("select u.id::text")
      ? [{ ...row, userId: "00000000-0000-4000-8000-0000000000aa" }]
      : updateRows
  );
  const principal = await authentication.resolveSession("token");
  const writes = queries.filter((query) =>
    query.sql.trim().startsWith("update crm.user_sessions")
  );
  return { principal, queries, writes };
}

/** Whether an update statement sets the expiry, not merely filters on it. */
const slides = (sql: string) =>
  /set last_seen_at = \$\d+, expires_at = \$\d+/.test(sql);

Deno.test("[REL-136] a stale remembered session slides its expiry with the presence write, once", async () => {
  const createdAt = new Date(NOW.getTime() - 2 * DAY);
  const expiresAt = new Date(createdAt.getTime() + 14 * DAY);
  const { principal, writes } = await resolved({
    createdAt,
    expiresAt,
    presenceStale: true,
  });
  assertEquals(writes.length, 1, "one write carries presence and expiry");
  assertEquals(slides(writes[0]!.sql), true);
  assertEquals(principal?.remembered, true);
  assertEquals(principal?.renewed, true);
  assertEquals(principal?.expiresAt, new Date(NOW.getTime() + 14 * DAY));
});

Deno.test("[REL-136] a remembered session read within the minute writes nothing", async () => {
  const createdAt = new Date(NOW.getTime() - 2 * DAY);
  const { principal, queries } = await resolved({
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 14 * DAY),
    presenceStale: false,
  });
  assertEquals(queries.length, 1, "the read is a single statement");
  assertEquals(principal?.renewed, false);
});

Deno.test("[REL-136] a remembered session slid within the hour only records presence", async () => {
  const createdAt = new Date(NOW.getTime() - 2 * DAY);
  const { principal, writes } = await resolved({
    createdAt,
    expiresAt: new Date(NOW.getTime() + 14 * DAY - 10 * 60_000),
    presenceStale: true,
  });
  assertEquals(writes.length, 1);
  assertEquals(slides(writes[0]!.sql), false);
  assertEquals(principal?.renewed, false);
});

Deno.test("[REL-136] a remembered session never slides past thirty days from creation", async () => {
  const createdAt = new Date(NOW.getTime() - 20 * DAY);
  const { principal, writes } = await resolved({
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 28 * DAY),
    presenceStale: true,
  });
  assertEquals(slides(writes[0]!.sql), true);
  assertEquals(principal?.expiresAt, new Date(createdAt.getTime() + 30 * DAY));

  const capped = await resolved({
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 30 * DAY),
    presenceStale: true,
  });
  assertEquals(slides(capped.writes[0]!.sql), false);
  assertEquals(capped.principal?.renewed, false);
});

Deno.test("[REL-136] a session that was not remembered never slides", async () => {
  const createdAt = new Date(NOW.getTime() - 6 * HOUR);
  const { principal, writes } = await resolved({
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 12 * HOUR),
    presenceStale: true,
  });
  assertEquals(slides(writes[0]!.sql), false);
  assertEquals(principal?.remembered, false);
  assertEquals(principal?.renewed, false);
  assertEquals(principal?.expiresAt, new Date(createdAt.getTime() + 12 * HOUR));
});

Deno.test("[REL-136] a slide that lost a race with a revocation reports no renewal", async () => {
  const createdAt = new Date(NOW.getTime() - 2 * DAY);
  const { principal } = await resolved(
    {
      createdAt,
      expiresAt: new Date(createdAt.getTime() + 14 * DAY),
      presenceStale: true,
    },
    [],
  );
  assertEquals(principal?.renewed, false);
});

/** Rotating a session whose row the lock query finds, or does not find. */
async function rotated(
  row: { readonly createdAt: Date; readonly expiresAt: Date } | undefined,
) {
  const { authentication, database, queries } = recorded((sql) =>
    sql.includes("for update")
      ? row ? [{ ...row, ipAddress: "203.0.113.9", userAgent: "Firefox" }] : []
      : []
  );
  const session = await authentication.rotateSession({
    ipAddress: "203.0.113.10",
    token: "old-token",
    transaction: { opaque: database },
    userAgent: "Firefox 2",
    userId: "00000000-0000-4000-8000-0000000000aa",
  });
  const sqls = queries.map((query) => query.sql.trim());
  return {
    insert: queries.find((query) =>
      query.sql.includes("insert into crm.user_sessions")
    ),
    revoked: sqls.some((sql) =>
      sql.startsWith("update crm.user_sessions set revoked_at")
    ),
    session,
    writes:
      sqls.filter((sql) => sql.startsWith("insert") || sql.startsWith("update"))
        .length,
  };
}

Deno.test("[REL-137] rotating a session replaces it with one created now, keeping its mode", async () => {
  const createdAt = new Date(NOW.getTime() - 5 * HOUR);
  const fixed = await rotated({
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 12 * HOUR),
  });
  assertEquals(fixed.revoked, true, "the old row is revoked");
  assertEquals(fixed.session?.token, "raw-token");
  assertEquals(
    fixed.session?.expiresAt,
    new Date(NOW.getTime() + 12 * HOUR),
    "a twelve-hour session starts a fresh twelve hours",
  );
  assertEquals(
    fixed.insert?.parameters.filter((value) =>
      value instanceof Date && value.getTime() === NOW.getTime()
    ).length,
    2,
    "created_at and last_seen_at are now, so the next three hours are covered",
  );

  const longCreated = new Date(NOW.getTime() - 20 * DAY);
  const kept = await rotated({
    createdAt: longCreated,
    expiresAt: new Date(longCreated.getTime() + 29 * DAY),
  });
  assertEquals(
    kept.session?.expiresAt,
    new Date(NOW.getTime() + 14 * DAY),
    "a remembered session starts a fresh fourteen days",
  );
});

Deno.test("[REL-137] rotating a session that is not live changes nothing", async () => {
  const gone = await rotated(undefined);
  assertEquals(gone.session, undefined);
  assertEquals(gone.writes, 0, "no row is revoked or created");
});

Deno.test("[REL-137] a password is verified against the account's own hash", async () => {
  const check = async (
    rows: Record<string, unknown>[],
    verify: PasswordHasher["verify"],
  ) => {
    const { authentication, database } = recorded(() => rows, NOW, verify);
    return await authentication.verifyPassword({
      password: "secret",
      transaction: { opaque: database },
      userId: "00000000-0000-4000-8000-0000000000aa",
    });
  };
  assertEquals(
    await check(
      [{ passwordHash: "hash" }],
      (password, hash) =>
        Promise.resolve(password === "secret" && hash === "hash"),
    ),
    true,
  );
  assertEquals(
    await check([{ passwordHash: "hash" }], () => Promise.resolve(false)),
    false,
  );
  assertEquals(
    await check([{ passwordHash: null }], () => Promise.resolve(true)),
    false,
    "an account without a password never verifies",
  );
  assertEquals(await check([], () => Promise.resolve(true)), false);
});
