/**
 * The default relationship types as rows: whether a workspace holds them, and
 * filling in what it lacks.
 *
 * Provisioning writes them for a new workspace. An older one may lack some, or
 * still show the keys the first version of the vocabulary had for labels, and
 * is brought up to date the first time its types are read for use, listed on
 * the settings page, or matched by an import.
 *
 * A workspace holds a default when any of its types reads like it, in any
 * capitals. One it renamed or made itself serves as well as the one it was
 * given, and nobody could tell a second one from it.
 */

import { type Kysely, sql } from "kysely";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";
import { DEFAULT_RELATIONSHIP_TYPE_VOCABULARY } from "../../domain/registration_rules.ts";

/** The defaults as a `values` list: labels, keys, and order. */
function expectedDefaults() {
  return sql`expected (
      forward_label, reverse_label, forward_key, reverse_key, sort_order
    ) as (
      values ${
    sql.join(
      DEFAULT_RELATIONSHIP_TYPE_VOCABULARY.types.map((type) =>
        sql`(${type.forwardLabel}::text, ${type.reverseLabel}::text,
          ${type.forwardKey}::text, ${type.reverseKey}::text,
          ${type.sortOrder}::integer)`
      ),
    )
  })`;
}

/** Whether a type of the workspace reads like the default in `expected`. */
function isHeld(workspaceId: string) {
  return sql`exists (
      select 1 from crm.relationship_types held
      where held.workspace_id = ${workspaceId}::uuid
        and lower(held.forward_label) = lower(expected.forward_label)
        and lower(held.reverse_label) = lower(expected.reverse_label)
    )`;
}

/** Whether the workspace holds every default. */
export async function holdsDefaultRelationshipTypes(
  database: Kysely<ApplicationDatabase>,
  workspaceId: string,
): Promise<boolean> {
  const result = await sql<{ readonly complete: boolean }>`
    with ${expectedDefaults()}
    select bool_and(${isHeld(workspaceId)}) as complete from expected
  `.execute(database);
  return result.rows[0]?.complete === true;
}

/**
 * Relabels the types the first version seeded or imported and adds the
 * defaults that are missing, under the vocabulary's own lock. A caller asks
 * `holdsDefaultRelationshipTypes` first, so a workspace that is up to date
 * never waits for it (AUD-K2).
 */
export async function fillDefaultRelationshipTypes(
  database: Kysely<ApplicationDatabase>,
  workspaceId: string,
): Promise<void> {
  await sql`
    select pg_advisory_xact_lock(
      hashtextextended(${workspaceId},
        ${DEFAULT_RELATIONSHIP_TYPE_VOCABULARY.version})
    )
  `.execute(database);
  // The row keeps its identifier, so every relationship keeps its type. Only a
  // row that still carries the keys is relabelled, which a rename may change
  // while this waits for it, and only one the vocabulary or an import brought:
  // a type made by hand can be deleted and is in no group. Where another type
  // already reads like the default, the one with the keys stays as it is. This
  // happens once: a workspace that shows more labels than keys has been
  // relabelled, and a key in it is a name somebody chose.
  await sql`
    with ${expectedDefaults()}, keyed as (
      select expected.*, ${isHeld(workspaceId)} as is_held, exists (
          select 1 from crm.relationship_types seeded
          where seeded.workspace_id = ${workspaceId}::uuid and seeded.is_system
            and (seeded.forward_label, seeded.reverse_label)
              = (expected.forward_key, expected.reverse_key)
        ) as shows_keys
      from expected
      where (forward_key, reverse_key) <> (forward_label, reverse_label)
    )
    update crm.relationship_types type
    set forward_label = keyed.forward_label,
      reverse_label = keyed.reverse_label, updated_at = now()
    from keyed
    where type.workspace_id = ${workspaceId}::uuid
      and (type.group_id is not null or not type.can_delete)
      and (type.forward_label, type.reverse_label)
        = (keyed.forward_key, keyed.reverse_key)
      and not keyed.is_held
      and (
        select count(*) filter (where is_held)
          <= count(*) filter (where shows_keys)
        from keyed
      )
  `.execute(database);
  await sql`
    with ${expectedDefaults()}
    insert into crm.relationship_types (
      workspace_id, forward_label, reverse_label, is_system, can_delete,
      is_archived, sort_order
    )
    select ${workspaceId}::uuid, expected.forward_label,
      expected.reverse_label, true, false, false, expected.sort_order
    from expected
    where not ${isHeld(workspaceId)}
  `.execute(database);
}
