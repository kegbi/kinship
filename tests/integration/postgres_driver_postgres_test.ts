/**
 * The application pool keeps Postgres.js 3.4's parameter typing on 4.x
 * (REL-135).
 *
 * Postgres.js 4 sends a `Date`, a boolean, a `bigint`, or an array without a
 * type and lets the server decide; 3.4 typed each from the value. Raw `sql`
 * templates are not checked by `deno check`, so a statement that passed a
 * value where only its type decided the result would change meaning or fail
 * with no compile error. The pool asks for 3.4's typing (`infer: true`) until
 * every such template states its own casts.
 */

import { sql } from "kysely";
import { connectDatabase } from "../../packages/backend/platform/postgres/database.ts";
import { assert, assertEquals } from "../../packages/backend/testing/assert.ts";
import { requireDatabaseUrl } from "../support/database.ts";

Deno.test("[REL-135] the pool types a Date, a boolean, and a bigint from the value, as Postgres.js 3.4 did", async () => {
  const connection = connectDatabase(requireDatabaseUrl());
  try {
    const at = new Date("2026-12-02T11:00:00.000Z");
    const result = await sql<{
      readonly at: unknown;
      readonly day: unknown;
      readonly flag: unknown;
      readonly next: unknown;
    }>`
      select ${at} as at, date_trunc('day', ${at}) as day,
        ${true} as flag, ${2n ** 40n} + 1 as next
    `.execute(connection.db);
    const [row] = result.rows;
    assert(row?.at instanceof Date, `a Date came back as ${typeof row?.at}`);
    assertEquals(row.at.toISOString(), at.toISOString());
    assert(row.day instanceof Date, "date_trunc could not type its Date");
    assertEquals(row.flag, true);
    assertEquals(String(row.next), "1099511627777");
  } finally {
    await connection.destroy();
  }
});
