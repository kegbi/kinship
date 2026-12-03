import { Kysely, sql } from "kysely";
import { PostgresJSDialect } from "kysely-postgres-js";
import type postgres from "postgres";
import { assert, assertEquals } from "../../testing/assert.ts";
import { type ApplicationDatabase, preparedStatements } from "./database.ts";
import { isConnectionLost } from "./errors.ts";

/** A reserved connection that records its release. */
function reservedConnection(released: string[], name: string) {
  return Object.assign(
    () => Promise.resolve([]),
    {
      release: () => released.push(name),
      unsafe: () => Promise.resolve(Object.assign([], { command: "SELECT" })),
    },
  ) as unknown as postgres.ReservedSql;
}

/** A pool whose reservations are answered by `answer`. */
function pool(answer: () => Promise<postgres.ReservedSql>) {
  return {
    end: () => Promise.resolve(),
    options: {},
    reserve: answer,
  } as unknown as Pick<postgres.Sql, "end" | "options" | "reserve">;
}

function database(
  client: Pick<postgres.Sql, "end" | "options" | "reserve">,
  reserveTimeoutMs: number,
) {
  return new Kysely<ApplicationDatabase>({
    dialect: new PostgresJSDialect({
      postgres: preparedStatements(client, reserveTimeoutMs),
    }),
  });
}

/** How `work` settles, or `pending` if it has not within `milliseconds`. */
async function settledWithin(work: Promise<unknown>, milliseconds: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.then(
        () => ({ status: "fulfilled" as const }),
        (reason: unknown) => ({ reason, status: "rejected" as const }),
      ),
      new Promise<{ readonly status: "pending" }>((resolve) =>
        timer = setTimeout(() => resolve({ status: "pending" }), milliseconds)
      ),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

Deno.test("[REL-131] a statement whose pool never answers its reservation fails as a lost connection", async () => {
  // Postgres.js 3.4 can strand a reservation: a waiter handed to a connecting
  // connection and then also to one an idle or lifetime close reopens is
  // dropped by both, and its promise never settles. The statement must fail
  // instead, so a worker tick or a request ends rather than waiting forever.
  const db = database(pool(() => new Promise(() => {})), 20);
  const outcome = await settledWithin(sql`select 1`.execute(db), 1_000);
  assert(
    outcome.status === "rejected",
    `the statement was ${outcome.status}`,
  );
  assert(
    isConnectionLost(outcome.reason),
    "a stranded reservation is not reported as a lost connection",
  );
});

Deno.test("[REL-131] a reservation answered after it gave up is released at once", async () => {
  const released: string[] = [];
  let answer: (connection: postgres.ReservedSql) => void = () => {};
  const db = database(
    pool(() => new Promise((resolve) => answer = resolve)),
    10,
  );
  const outcome = await settledWithin(sql`select 1`.execute(db), 1_000);
  assertEquals(outcome.status, "rejected");
  answer(reservedConnection(released, "late"));
  await Promise.resolve();
  assertEquals(
    released,
    ["late"],
    "the late connection was kept from the pool",
  );
});

Deno.test("[REL-131] a reservation answered in time runs the statement and keeps no timer", async () => {
  const released: string[] = [];
  const db = database(
    pool(() => Promise.resolve(reservedConnection(released, "prompt"))),
    60_000,
  );
  const outcome = await settledWithin(sql`select 1`.execute(db), 1_000);
  assertEquals(outcome.status, "fulfilled");
  assertEquals(
    released,
    ["prompt"],
    "the connection went back once, after use",
  );
  // The test sanitizer fails this case if the 60 s reservation timer leaked.
});

Deno.test("[REL-131] a reservation the pool refuses fails with the pool's own error", async () => {
  const refused = Object.assign(new Error("too many clients"), {
    code: "53300",
  });
  const db = database(pool(() => Promise.reject(refused)), 60_000);
  const outcome = await settledWithin(sql`select 1`.execute(db), 1_000);
  assert(outcome.status === "rejected", `the statement was ${outcome.status}`);
  assert(outcome.reason === refused, "the pool's error was replaced");
});

Deno.test("[REL-131] a late connection whose pool has already ended is let go quietly", async () => {
  // The worker rebuilds its pool after a RESERVE_TIMEOUT and ends the old
  // one, so the stranded connection may arrive at a pool that refuses it back.
  let answer: (connection: postgres.ReservedSql) => void = () => {};
  const db = database(
    pool(() => new Promise((resolve) => answer = resolve)),
    10,
  );
  const outcome = await settledWithin(sql`select 1`.execute(db), 1_000);
  assertEquals(outcome.status, "rejected");
  answer(
    Object.assign(() => Promise.resolve([]), {
      release: () => {
        throw new Error("the pool has ended");
      },
    }) as unknown as postgres.ReservedSql,
  );
  // An unhandled rejection from the release fails this test.
  await new Promise((resolve) => setTimeout(resolve, 10));
});

Deno.test("[REL-135] a reservation that gave up leaves the pool's queue", async () => {
  // Postgres.js 4 lets a queued reservation be cancelled, so it does not
  // later take a connection only to hand it straight back.
  let cancelled = 0;
  const db = database(
    pool(() =>
      Object.assign(new Promise<postgres.ReservedSql>(() => {}), {
        cancel: () => {
          cancelled += 1;
        },
      })
    ),
    10,
  );
  const outcome = await settledWithin(sql`select 1`.execute(db), 1_000);
  assertEquals(outcome.status, "rejected");
  assertEquals(cancelled, 1, "the stranded waiter stayed queued");
});
