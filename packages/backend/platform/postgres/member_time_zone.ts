/**
 * The time zone a member's days are counted in, stated once: their own
 * preference, the workspace's default, or UTC.
 *
 * Today and the directory both ask it before they decide what is due today.
 * The two tables belong to `workspaces`: a read model that uses this file
 * declares that module among its sources in
 * `docs/architecture/module-boundaries.yaml`.
 */

import { type Kysely, sql } from "kysely";
import type { ApplicationDatabase } from "./database.ts";

/** The member's IANA time zone. `database` is workspace-scoped. */
export async function memberTimeZone(
  database: Kysely<ApplicationDatabase>,
  member: { readonly memberId: string; readonly workspaceId: string },
): Promise<string> {
  const found = await sql<{ readonly timezone: string }>`
    select coalesce(
      (select preference.timezone from crm.member_preferences preference
        where preference.member_id = ${member.memberId}::uuid),
      (select setting.default_timezone from crm.workspace_settings setting
        where setting.workspace_id = ${member.workspaceId}::uuid),
      'UTC') as timezone
  `.execute(database);
  return found.rows[0]!.timezone;
}
