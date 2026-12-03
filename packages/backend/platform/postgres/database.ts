import { Kysely } from "kysely";
import { PostgresJSDialect } from "kysely-postgres-js";
import postgres from "postgres";
import type { DB } from "./generated/database.ts";

/**
 * Every `crm` table as `crm.<table>`, generated from the migrated canonical
 * DDL by `tools/tasks/run.ts schema-types`. A query built with Kysely's query
 * builder against it is checked by `deno check`; raw `sql` templates are not.
 */
export type Database = DB;

/**
 * The untyped view modules that have not adopted `Database` yet still use.
 * Each module moves to `Database` in its own ticket, after which this goes.
 */
export type ApplicationDatabase = Record<string, never>;

export interface DatabaseConnection {
  readonly db: Kysely<ApplicationDatabase>;
  destroy(): Promise<void>;
}

/**
 * The most connections one `connectDatabase` pool opens. Exported so a check
 * that must reserve every connection of the pool at once holds exactly this
 * many: fewer would miss some, more would wait forever for a free one.
 */
export const DATABASE_POOL_MAX = 8;

/**
 * How long one statement of a request may run before PostgreSQL cancels it
 * (SECA-15). It sits below the gateway's 15 s, so a stalled database frees the
 * API's connection and answers 503 before the gateway gives up with a 504.
 * A read model that bounds its own statements more tightly (search, the
 * calendar feed) still does so with `SET LOCAL` inside its transaction.
 */
export const REQUEST_STATEMENT_TIMEOUT_MS = 10_000;

/**
 * How long a pooled connection may sit unused before it is closed. An
 * interactive pause between two clicks is shorter than this, so the next
 * request does not pay for a new backend and its SCRAM exchange (BEQ-04).
 */
export const DATABASE_IDLE_TIMEOUT_SECONDS = 120;

/**
 * How long a connection lives at most. It bounds the per-connection prepared
 * statement cache and lets a pool follow a failover or a changed setting.
 */
export const DATABASE_MAX_LIFETIME_SECONDS = 30 * 60;

/**
 * How long a statement waits for a pooled connection before it fails
 * (REL-131).
 *
 * Postgres.js 3.4 can strand a reservation. A waiter it hands to a connection
 * that is connecting can be handed again, by an idle or lifetime close, to a
 * second connection it reopens; each drops the waiter once connected, and its
 * promise never settles. The worker sat on one for five days with no socket
 * open and nothing logged. A wait this long is never ordinary: eight
 * connections each bounded by a statement timeout free up far sooner, and the
 * gateway gives up on a request after fifteen seconds. So the statement fails
 * as a lost connection, which the worker logs and reconnects from; an API
 * request the gateway has already answered with a timeout ends as unavailable
 * instead of holding its handler forever.
 */
export const DATABASE_RESERVE_TIMEOUT_MS = 30_000;

/** The code a reservation the pool did not answer in time fails with. */
export const RESERVE_TIMEOUT_CODE = "RESERVE_TIMEOUT";

/** A reservation the pool did not answer in time; see the timeout above. */
export class ReserveTimeoutError extends Error {
  readonly code = RESERVE_TIMEOUT_CODE;

  constructor(milliseconds: number) {
    super(`No pooled connection was reserved within ${milliseconds} ms.`);
    this.name = "ReserveTimeoutError";
  }
}

/** What a caller may change about the pool. */
export interface DatabaseOptions {
  /**
   * Called with each statement's text as it is sent, so a suite can count
   * the statements one request costs. Production passes nothing.
   */
  readonly onStatement?: (text: string) => void;
  /**
   * How long a statement waits for a pooled connection, in milliseconds;
   * `DATABASE_RESERVE_TIMEOUT_MS` when absent.
   */
  readonly reserveTimeoutMs?: number;
  /**
   * The statement timeout, in milliseconds. The API keeps the request bound;
   * the worker, which no gateway waits on, passes its own.
   */
  readonly statementTimeoutMs?: number;
}

/**
 * A connection from `reserve`, or a `ReserveTimeoutError` once `milliseconds`
 * pass without one. A connection that arrives after that goes straight back
 * to the pool, so giving up never leaks it.
 */
function reserveWithin(
  reserve: () => Promise<postgres.ReservedSql>,
  milliseconds: number,
): Promise<postgres.ReservedSql> {
  return new Promise((resolve, reject) => {
    let expired = false;
    const waiting: Promise<postgres.ReservedSql> & {
      readonly cancel?: () => unknown;
    } = reserve();
    const timer = setTimeout(() => {
      expired = true;
      reject(new ReserveTimeoutError(milliseconds));
      // Postgres.js 4 takes a cancelled waiter out of its queue (REL-135).
      try {
        waiting.cancel?.();
      } catch {
        // A driver without the cancel still releases a late connection below.
      }
    }, milliseconds);
    waiting.then((reserved) => {
      clearTimeout(timer);
      if (!expired) {
        resolve(reserved);
        return;
      }
      try {
        reserved.release();
      } catch {
        // The pool ended meanwhile (the worker rebuilt it); nothing to return.
      }
    }, (error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/**
 * The client as the Kysely dialect sees it, with every parameterized
 * statement prepared.
 *
 * The dialect sends each statement through `unsafe(sql, parameters)`, and
 * postgres.js prepares nothing sent that way unless asked, so the pool's
 * `prepare: true` alone had no effect: every statement was parsed and planned
 * afresh, and one with parameters cost an extra describe round trip before it
 * could be bound (BEQ-04). Asking for it here prepares each distinct statement
 * text once per connection; postgres.js re-prepares one a schema change has
 * invalidated. A raw statement without parameters keeps the simple protocol,
 * so `begin`, `commit`, and `rollback` are unchanged; since kysely-postgres-js
 * 5 a query-builder statement is prepared even without parameters.
 *
 * Each reservation is bounded by `reserveTimeoutMs` (REL-131).
 */
export function preparedStatements(
  client: Pick<postgres.Sql, "end" | "options" | "reserve">,
  reserveTimeoutMs: number = DATABASE_RESERVE_TIMEOUT_MS,
) {
  return () => ({
    end: () => client.end(),
    // The dialect reads it only to tell Bun's SQL from Postgres.js.
    options: client.options,
    async reserve() {
      const reserved = await reserveWithin(
        () => client.reserve(),
        reserveTimeoutMs,
      );
      return {
        release: () => reserved.release(),
        unsafe: (
          text: string,
          parameters: postgres.ParameterOrJSON<never>[] = [],
          queryOptions: postgres.UnsafeQueryOptions = {},
        ) =>
          reserved.unsafe(text, parameters, {
            ...queryOptions,
            prepare: true,
          }),
      };
    },
  });
}

export function connectDatabase(
  url: string,
  options: DatabaseOptions = {},
): DatabaseConnection {
  const { onStatement } = options;
  const client = postgres(url, {
    connect_timeout: 5,
    connection: {
      statement_timeout: options.statementTimeoutMs ??
        REQUEST_STATEMENT_TIMEOUT_MS,
    },
    ...(onStatement
      ? { debug: (_connection: number, text: string) => onStatement(text) }
      : {}),
    idle_timeout: DATABASE_IDLE_TIMEOUT_SECONDS,
    // Postgres.js 4 leaves a Date, boolean, bigint, or array untyped for the
    // server to decide; 3.4 typed each from the value. Raw `sql` templates are
    // not type-checked, so the pool keeps 3.4's typing (REL-135) until every
    // template states its own casts.
    infer: true,
    max: DATABASE_POOL_MAX,
    max_lifetime: DATABASE_MAX_LIFETIME_SECONDS,
    prepare: true,
  });
  const db = new Kysely<ApplicationDatabase>({
    dialect: new PostgresJSDialect({
      postgres: preparedStatements(
        client,
        options.reserveTimeoutMs ?? DATABASE_RESERVE_TIMEOUT_MS,
      ),
    }),
  });
  return { db, destroy: () => db.destroy() };
}
