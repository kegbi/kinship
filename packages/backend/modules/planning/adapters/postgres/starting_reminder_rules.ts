import { type Kysely, sql } from "kysely";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";
import { databaseFromSession } from "../../../../platform/postgres/session.ts";
import { STARTING_REMINDER_RULES } from "../../domain/starting_reminder_rules.ts";

/**
 * Gives a workspace that keeps no reminder rule the starting ones, under the
 * rules' own lock, and answers how many it wrote. An older workspace gets them
 * turned off (`active: false`): it is offered the rules without being sent
 * anything it was not sent before.
 */
export async function fillStartingReminderRules(
  database: Kysely<ApplicationDatabase>,
  workspaceId: string,
  options: { readonly active: boolean },
): Promise<number> {
  const kept = sql`
    select 1 from crm.reminder_rules where workspace_id = ${workspaceId}::uuid
  `;
  if ((await sql`${kept} limit 1`.execute(database)).rows.length > 0) return 0;
  await sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 31))`
    .execute(database);
  const written = await sql`
    insert into crm.reminder_rules (workspace_id, days_before, is_active)
    select ${workspaceId}::uuid, rule.days_before,
      rule.is_active and ${options.active}
    from unnest(
      ${STARTING_REMINDER_RULES.map((rule) => rule.daysBefore)}::integer[],
      ${STARTING_REMINDER_RULES.map((rule) => rule.isActive)}::boolean[]
    ) as rule (days_before, is_active)
    where not exists (${kept})
    on conflict do nothing
    returning id
  `.execute(database);
  return written.rows.length;
}

/** Provisions a new workspace's rules; `workspaces` declares the port. */
export class PostgresStartingReminderRules {
  async provision(command: {
    readonly transaction: { readonly opaque: unknown };
    readonly workspaceId: string;
  }): Promise<void> {
    const written = await fillStartingReminderRules(
      databaseFromSession(command.transaction),
      command.workspaceId,
      { active: true },
    );
    if (written !== STARTING_REMINDER_RULES.length) {
      throw new Error("Starting reminder-rule postconditions failed.");
    }
  }
}
