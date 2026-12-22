import { sql } from "kysely";
import { CALENDAR_FEED_SCOPE } from "../../../../modules/api-access/public.ts";
import { pickDefined } from "../../../../platform/postgres/rows.ts";
import { databaseFromSession } from "../../../../platform/postgres/session.ts";
import { instantColumn } from "../../../../platform/postgres/timestamps.ts";
import type {
  AdministeredSettings,
  MemberSettings,
  SettingsOverviewRepository,
} from "../../application/get_settings_overview.ts";

interface MemberRow {
  readonly contact_method_types: number;
  readonly default_currency: string | null;
  readonly default_reminder_time: string;
  readonly default_timezone: string;
  readonly locale: string;
  readonly measurement_system: "imperial" | "metric";
  readonly name: string;
  readonly relationship_types: number;
  readonly tags: number;
  readonly timezone: string;
}

interface AdministeredRow {
  readonly active: number;
  readonly api_tokens: number;
  readonly bytes: string;
  readonly files: number;
  readonly invited: number;
  readonly last_export_at: string | null;
  readonly last_import_at: string | null;
}

/** One statement for each part, counting what that setting's own page shows. */
export class PostgresSettingsOverviewRepository
  implements SettingsOverviewRepository {
  async readMember(
    command: Parameters<SettingsOverviewRepository["readMember"]>[0],
  ): Promise<MemberSettings | undefined> {
    const result = await sql<MemberRow>`
      select preference.locale, preference.measurement_system,
        coalesce(preference.timezone, setting.default_timezone, 'UTC')
          as timezone,
        workspace.name,
        setting.default_currency_code::text as default_currency,
        to_char(setting.default_reminder_time, 'HH24:MI')
          as default_reminder_time,
        coalesce(setting.default_timezone, 'UTC') as default_timezone,
        (
          select count(*)::int from crm.contact_method_types
          where workspace_id = workspace.id and not is_archived
        ) as contact_method_types,
        (
          select count(*)::int from crm.relationship_types
          where workspace_id = workspace.id and not is_archived
        ) as relationship_types,
        (
          select count(*)::int from crm.tags where workspace_id = workspace.id
        ) as tags
      from crm.workspaces workspace
      join crm.workspace_settings setting
        on setting.workspace_id = workspace.id
      join crm.member_preferences preference
        on preference.workspace_id = workspace.id
        and preference.member_id = ${command.memberId}::uuid
      where workspace.id = ${command.workspaceId}::uuid
    `.execute(databaseFromSession(command.transaction));
    const row = result.rows[0];
    return row && {
      preferences: {
        locale: row.locale,
        timezone: row.timezone,
        measurementSystem: row.measurement_system,
      },
      workspace: {
        name: row.name,
        ...pickDefined({ defaultCurrency: row.default_currency }),
        defaultReminderTime: row.default_reminder_time,
        timezone: row.default_timezone,
      },
      lists: {
        contactMethodTypes: row.contact_method_types,
        relationshipTypes: row.relationship_types,
        tags: row.tags,
      },
    };
  }

  async readAdministered(
    command: Parameters<SettingsOverviewRepository["readAdministered"]>[0],
  ): Promise<AdministeredSettings> {
    const { now, workspaceId } = command;
    const result = await sql<AdministeredRow>`
      select (
          select count(*)::int from crm.workspace_members
          where workspace_id = ${workspaceId}::uuid and status = 'active'
            and left_at is null
        ) as active,
        (
          select count(*)::int from crm.workspace_invitations
          where workspace_id = ${workspaceId}::uuid and status = 'pending'
            and expires_at > ${now}
        ) as invited,
        stored.files, stored.bytes,
        (
          select ${instantColumn("max(completed_at)")} from crm.data_exports
          where workspace_id = ${workspaceId}::uuid
        ) as last_export_at,
        (
          select ${instantColumn("max(completed_at)")} from crm.data_imports
          where workspace_id = ${workspaceId}::uuid and status = 'completed'
        ) as last_import_at,
        (
          select count(*)::int from crm.api_tokens
          where workspace_id = ${workspaceId}::uuid and revoked_at is null
            and (expires_at is null or expires_at > ${now})
            and not (${CALENDAR_FEED_SCOPE} = any(scopes))
        ) as api_tokens
      from (
        select count(*)::int as files,
          coalesce(sum(byte_size), 0)::text as bytes
        from crm.files
        where workspace_id = ${workspaceId}::uuid and deleted_at is null
          and status <> 'deleted'
      ) as stored
    `.execute(databaseFromSession(command.transaction));
    const row = result.rows[0]!;
    return {
      members: { active: row.active, invited: row.invited },
      files: { count: row.files, bytes: Number(row.bytes) },
      ...pickDefined({
        lastExportAt: row.last_export_at,
        lastImportAt: row.last_import_at,
      }),
      apiTokens: row.api_tokens,
    };
  }
}
