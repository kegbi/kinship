import { type Kysely, sql } from "kysely";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";
import { databaseFromSession } from "../../../../platform/postgres/session.ts";
import {
  STARTING_LISTS,
  type StartingList,
} from "../../domain/starting_lists.ts";
import type { StartingLists } from "../../ports/starting_lists.ts";

/** Where each list is kept, and the columns a starting entry sets there. */
const TABLES: Readonly<
  Record<StartingList, { readonly columns: string; readonly table: string }>
> = {
  "activity-types": {
    columns: "name, sort_order",
    table: "crm.activity_types",
  },
  "contact-labels": { columns: "label", table: "crm.contact_labels" },
  "contact-method-types": {
    columns: "name, sort_order, kind, protocol",
    table: "crm.contact_method_types",
  },
  "gender-options": {
    columns: "name, sort_order",
    table: "crm.gender_options",
  },
  "life-event-types": {
    columns: "name, sort_order",
    table: "crm.life_event_types",
  },
};

/**
 * Gives a workspace its starting entries for a list it keeps no entry in, and
 * answers whether the list was empty until now.
 *
 * A list that has an entry costs one lookup and no lock. Readers who find it
 * empty together take turns, so it is filled once. An import, and a change on
 * the settings page, hold the vocabulary lock (seed 23) while they write these
 * same lists; a read neither waits for them nor writes beside them, and leaves
 * the list to a later read.
 */
export async function fillStartingList(
  database: Kysely<ApplicationDatabase>,
  workspaceId: string,
  list: StartingList,
): Promise<boolean> {
  const { columns, table } = TABLES[list];
  const kept = sql`
    select 1 from ${sql.table(table)} where workspace_id = ${workspaceId}::uuid
  `;
  if ((await sql`${kept} limit 1`.execute(database)).rows.length > 0) {
    return false;
  }
  await sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 37))`
    .execute(database);
  const vocabulary = await sql<{ readonly free: boolean }>`
    select pg_try_advisory_xact_lock(hashtextextended(${workspaceId}, 23))
      as free
  `.execute(database);
  if (vocabulary.rows[0]?.free !== true) return false;
  const entries = STARTING_LISTS[list];
  await sql`
    insert into ${sql.table(table)} (workspace_id, ${sql.raw(columns)})
    select ${workspaceId}::uuid, ${sql.raw(columns)}
    from (
      select name, name as label, kind, protocol, sort_order
      from unnest(
        ${entries.map((entry) => entry.name)}::text[],
        ${entries.map((entry) => entry.kind ?? null)}::text[],
        ${entries.map((entry) => entry.protocol ?? null)}::text[]
      ) with ordinality as entry (name, kind, protocol, sort_order)
    ) starting
    where not exists (${kept})
    on conflict do nothing
  `.execute(database);
  return true;
}

export class PostgresStartingLists implements StartingLists {
  fill(command: Parameters<StartingLists["fill"]>[0]): Promise<boolean> {
    return fillStartingList(
      databaseFromSession(command.transaction),
      command.workspaceId,
      command.list,
    );
  }
}
