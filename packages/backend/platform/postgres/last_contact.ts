/**
 * When a person was last in contact, stated once.
 *
 * It is the newest of their calls, their conversations, each counting from its
 * newest message, and the activities they took part in. A note is written
 * about a person rather than with them, so it is no contact, and neither is
 * anything still ahead, such as a dinner entered two weeks before it. For a
 * person with none of these it is the last contact their stay-in-touch cadence
 * holds: an import brings that date without the history behind it.
 *
 * The directory's order and rows, the person's page, and Today's stay-in-touch
 * items all read it here, so no two screens disagree about one person. The
 * history belongs to `interactions` and the cadence to `planning`: a read model
 * that uses this file declares both among its sources in
 * `docs/architecture/module-boundaries.yaml`, since the architecture check
 * reads the read model's own adapters and not this file.
 *
 * It is one aggregate per person over the history rather than a subquery per
 * person: the directory orders a whole workspace by it, and a correlated
 * subquery did a person's worth of work for every person before the page's
 * limit. A thread's newest message and its own time fold into one maximum, the
 * same answer as each thread's greater time and then the newest thread.
 */

import { type Kysely, type RawBuilder, sql } from "kysely";
import type { ApplicationDatabase } from "./database.ts";
import { instantColumn } from "./timestamps.ts";

/** Restricts the column `personId` to `personIds`, when only those are asked for. */
function among(
  personId: string,
  personIds: readonly string[] | undefined,
): RawBuilder<unknown> {
  return personIds
    ? sql`and ${sql.raw(personId)} = any(${personIds}::uuid[])`
    : sql``;
}

/**
 * The part of the rule the interaction history alone answers, in the shape of
 * `lastContactByPerson`. It reads no table but those of `interactions`.
 */
export function recordedContactByPerson(
  workspaceId: string,
  personIds?: readonly string[],
): RawBuilder<unknown> {
  const only = (personId: string) => among(personId, personIds);
  return sql`(
    select contact.person_id, max(contact.contacted_at) as contacted_at
    from (
      select call.person_id, max(call.called_at) as contacted_at
      from crm.calls call
      where call.workspace_id = ${workspaceId}::uuid
        and call.called_at <= now() ${only("call.person_id")}
      group by call.person_id
      union all
      select thread.person_id, max(thread.happened_at)
      from crm.conversation_threads thread
      where thread.workspace_id = ${workspaceId}::uuid
        and thread.happened_at <= now() ${only("thread.person_id")}
      group by thread.person_id
      union all
      select thread.person_id, max(message.written_at)
      from crm.conversation_threads thread
      join crm.messages message on message.conversation_id = thread.id
        and message.written_at <= now()
      where thread.workspace_id = ${workspaceId}::uuid
        ${only("thread.person_id")}
      group by thread.person_id
      union all
      select participant.person_id, max(activity.happened_at)
      from crm.activity_participants participant
      join crm.activities activity on activity.id = participant.activity_id
        and activity.workspace_id = ${workspaceId}::uuid
        and activity.happened_at <= now()
      where participant.workspace_id = ${workspaceId}::uuid
        ${only("participant.person_id")}
      group by participant.person_id
    ) contact
    group by contact.person_id
  )`;
}

/**
 * A derived table `(person_id uuid, contacted_at timestamptz)` with a row for
 * every person of `workspaceId` who was ever in contact, or only for those of
 * `personIds` when given. Embed it in a `sql` template as a `from` or `join`
 * source with an alias.
 */
export function lastContactByPerson(
  workspaceId: string,
  personIds?: readonly string[],
): RawBuilder<unknown> {
  return sql`(
    select coalesce(recorded.person_id, kept.person_id) as person_id,
      coalesce(recorded.contacted_at, kept.last_contacted_at) as contacted_at
    from ${recordedContactByPerson(workspaceId, personIds)} recorded
    full join (
      select cadence.person_id, cadence.last_contacted_at
      from crm.stay_in_touch_cadences cadence
      where cadence.workspace_id = ${workspaceId}::uuid
        and cadence.last_contacted_at <= now()
        ${among("cadence.person_id", personIds)}
    ) kept on kept.person_id = recorded.person_id
  )`;
}

/**
 * The last contact of each of `personIds` who was ever in contact, by person
 * identifier: for a list already cut to what it shows. `database` is the
 * caller's workspace-scoped transaction.
 */
export async function lastContactOf(
  database: Kysely<ApplicationDatabase>,
  workspaceId: string,
  personIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (personIds.length === 0) return new Map();
  const found = await sql<
    { readonly contacted_at: string; readonly person_id: string }
  >`
    select last_contact.person_id::text,
      ${instantColumn("last_contact.contacted_at")} as contacted_at
    from ${lastContactByPerson(workspaceId, personIds)} last_contact
  `.execute(database);
  return new Map(found.rows.map((row) => [row.person_id, row.contacted_at]));
}
