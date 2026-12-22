import { readWithinWorkspace } from "../../../../platform/postgres/transactions.ts";
import { sql } from "kysely";
import type { Kysely, RawBuilder } from "kysely";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";
import { personDisplayNameSql } from "../../../../platform/postgres/person_display.ts";
import { pickDefined } from "../../../../platform/postgres/rows.ts";
import { instantColumn } from "../../../../platform/postgres/timestamps.ts";
import { UNNAMED_PERSON } from "../../../../modules/people/public.ts";
import type {
  CallRecord,
  CommunicationRecord,
  ConversationRecord,
  InteractionKind,
} from "../../../../modules/interactions/public.ts";
import type { ActivityReportItem } from "../../../activity-report/public.ts";
import type { TodayInteractionsRepository } from "../../application/get_today_interactions.ts";

/** The most messages a conversation is answered with, as its contract says. */
const MESSAGE_LIMIT = 50;

interface TodayRow {
  readonly activity_type: string | null;
  readonly body: string | null;
  readonly happened_at: string;
  readonly id: string;
  readonly is_favorited: boolean | null;
  readonly kind: InteractionKind;
  readonly participants: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  readonly summary: string | null;
  readonly updated_at: string;
}

function item(row: TodayRow): ActivityReportItem | undefined {
  if (row.kind === "activity" && row.summary) {
    return {
      ...pickDefined({ activityType: row.activity_type }),
      emotions: [],
      happenedAt: row.happened_at,
      id: row.id,
      kind: "activity",
      participants: row.participants,
      summary: row.summary,
      updatedAt: row.updated_at,
    };
  }
  const participant = row.participants[0];
  return row.kind === "note" && row.body && participant
    ? {
      body: row.body,
      createdAt: row.happened_at,
      id: row.id,
      isFavorited: row.is_favorited === true,
      kind: "note",
      participants: [participant],
      updatedAt: row.updated_at,
    }
    : undefined;
}

/** A row of any kind, with what only a call or a conversation says. */
interface RecentRow extends TodayRow {
  readonly call:
    | Pick<
      CallRecord,
      "contactWasCaller" | "content" | "createdAt" | "emotions"
    >
    | null;
  readonly conversation:
    | Pick<
      ConversationRecord,
      "channelType" | "contactMethod" | "createdAt" | "messages" | "title"
    >
    | null;
}

function recentItem(
  row: RecentRow,
): ActivityReportItem | CommunicationRecord | undefined {
  const [person] = row.participants;
  if (row.call && person) {
    return {
      ...row.call,
      calledAt: row.happened_at,
      id: row.id,
      kind: "call",
      person,
      updatedAt: row.updated_at,
    };
  }
  if (row.conversation && person) {
    return {
      ...row.conversation,
      happenedAt: row.happened_at,
      id: row.id,
      kind: "conversation",
      person,
      updatedAt: row.updated_at,
    };
  }
  return item(row);
}

export class PostgresTodayInteractionsRepository
  implements TodayInteractionsRepository {
  constructor(private readonly database: Kysely<ApplicationDatabase>) {}

  async getRecentActivity(
    command: Parameters<TodayInteractionsRepository["getRecentActivity"]>[0],
  ): Promise<
    Awaited<ReturnType<TodayInteractionsRepository["getRecentActivity"]>>
  > {
    return await readWithinWorkspace(
      this.database,
      command.workspaceId,
      async (database) => {
        // Each kind takes its own most recent page first, on the real
        // `timestamptz` the activities index is ordered by, so the history behind
        // the page is never read; only those survivors gather participants and
        // names, and the final sort sees at most a page of each kind. A kind the
        // workspace turned off, or the reader did not ask for, is not read at all.
        const shown = (key: string) =>
          sql`not exists (select 1 from hidden where hidden.key = ${key})`;
        const communicated = (key: string) =>
          command.communications ? shown(key) : sql`false`;
        const named = sql`jsonb_build_array(jsonb_build_object(
          'id', person.id::text,
          'name', ${sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))}
        ))`;
        const known = (person: RawBuilder<unknown>) =>
          sql`exists (select 1 from crm.people person
            where person.id = ${person}
              and person.workspace_id = ${command.workspaceId}::uuid
              and person.deleted_at is null)`;
        const rows = await sql<RecentRow>`
      with hidden as materialized (
        select module.key from crm.workspace_profile_modules module
        where module.workspace_id = ${command.workspaceId}::uuid
          and not module.is_active
      ), recent_activity as (
        select activity.id, activity.activity_type_id, activity.summary,
          activity.happened_at, activity.updated_at
        from crm.activities activity
        where activity.workspace_id = ${command.workspaceId}::uuid
          and ${shown("activities")}
        order by activity.happened_at desc, activity.id desc
        limit ${command.recentLimit}
      ), recent_note as (
        select note.id, note.person_id, note.body, note.is_favorited,
          note.created_at, note.updated_at
        from crm.notes note
        where note.workspace_id = ${command.workspaceId}::uuid
          and ${shown("notes")}
          and ${known(sql`note.person_id`)}
        order by note.created_at desc, note.id desc
        limit ${command.recentLimit}
      ), recent_call as (
        select call.*
        from crm.calls call
        where call.workspace_id = ${command.workspaceId}::uuid
          and ${communicated("calls")}
          and ${known(sql`call.person_id`)}
        order by call.called_at desc, call.id desc
        limit ${command.recentLimit}
      ), recent_thread as (
        select thread.*
        from crm.conversation_threads thread
        where thread.workspace_id = ${command.workspaceId}::uuid
          and ${communicated("conversations")}
          and ${known(sql`thread.person_id`)}
        order by thread.happened_at desc, thread.id desc
        limit ${command.recentLimit}
      ), projection as (
        select activity.id, 'activity'::text as kind, activity.summary,
          coalesce(
            nullif(activity_type.name, ''), activity_type.translation_key
          ) as activity_type,
          null::text as body, null::boolean as is_favorited,
          activity.happened_at, activity.updated_at,
          coalesce(participants.value, '[]'::jsonb) as participants,
          null::jsonb as call, null::jsonb as conversation
        from recent_activity activity
        left join crm.activity_types activity_type
          on activity_type.id = activity.activity_type_id
          and activity_type.workspace_id = ${command.workspaceId}::uuid
        left join lateral (
          select jsonb_agg(jsonb_build_object(
            'id', person.id::text,
            'name', ${sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))}
          ) order by lower(coalesce(person.given_name, person.nickname, '')), person.id) as value
          from crm.activity_participants link
          join crm.people person on person.id = link.person_id
            and person.workspace_id = ${command.workspaceId}::uuid
            and person.deleted_at is null
          where link.activity_id = activity.id
        ) participants on true
        union all
        select note.id, 'note'::text, null::text, null::text, note.body,
          note.is_favorited, note.created_at, note.updated_at, ${named},
          null::jsonb, null::jsonb
        from recent_note note
        join crm.people person on person.id = note.person_id
          and person.workspace_id = ${command.workspaceId}::uuid
        union all
        select call.id, 'call'::text, null::text, null::text, null::text,
          null::boolean, call.called_at, call.updated_at, ${named},
          jsonb_strip_nulls(jsonb_build_object(
            'contactWasCaller', call.contact_was_caller,
            'content', call.content,
            'createdAt', ${instantColumn("call.created_at")},
            'emotions', coalesce((
              select jsonb_agg(jsonb_build_object('id', emotion.id::text,
                'name', emotion.name) order by emotion.sort_order,
                lower(emotion.name), emotion.id)
              from crm.call_emotions link
              join crm.emotion_options emotion on emotion.id = link.emotion_id
              where link.call_id = call.id
            ), '[]'::jsonb))), null::jsonb
        from recent_call call
        join crm.people person on person.id = call.person_id
          and person.workspace_id = ${command.workspaceId}::uuid
        union all
        select thread.id, 'conversation'::text, null::text, null::text,
          null::text, null::boolean, thread.happened_at, thread.updated_at,
          ${named}, null::jsonb,
          jsonb_strip_nulls(jsonb_build_object(
            'channelType', case when channel.id is not null then
              jsonb_build_object('id', channel.id::text, 'name',
                coalesce(nullif(channel.name, ''), 'Communication'))
            end,
            'contactMethod', case when method.id is not null then
              jsonb_build_object('id', method.id::text, 'value', method.value)
            end,
            'createdAt', ${instantColumn("thread.created_at")},
            'messages', coalesce((
              select jsonb_agg(jsonb_build_object('id', message.id::text,
                'content', message.content, 'direction', message.direction,
                'writtenAt', ${instantColumn("message.written_at")})
                order by message.written_at, message.id)
              from (
                select * from crm.messages newest
                where newest.conversation_id = thread.id
                order by newest.written_at desc, newest.id desc
                limit ${MESSAGE_LIMIT}
              ) message
            ), '[]'::jsonb),
            'title', thread.title))
        from recent_thread thread
        join crm.people person on person.id = thread.person_id
          and person.workspace_id = ${command.workspaceId}::uuid
        left join crm.contact_method_types channel
          on channel.id = thread.channel_type_id
          and channel.workspace_id = ${command.workspaceId}::uuid
        left join crm.person_contact_methods method
          on method.id = thread.contact_method_id
          and method.person_id = thread.person_id
      )
      select id::text, kind, summary, activity_type, body, is_favorited,
        participants, call, conversation,
        ${instantColumn("projection.happened_at")} as happened_at,
        ${instantColumn("projection.updated_at")} as updated_at
      from projection
      order by projection.happened_at desc, projection.id desc
      limit ${command.recentLimit}
    `.execute(database);
        return {
          items: rows.rows.flatMap((row) => {
            const mapped = recentItem(row);
            return mapped ? [mapped] : [];
          }),
          status: "ready",
        };
      },
    );
  }

  async getFavoriteNotes(
    command: Parameters<TodayInteractionsRepository["getFavoriteNotes"]>[0],
  ): Promise<
    Awaited<ReturnType<TodayInteractionsRepository["getFavoriteNotes"]>>
  > {
    return await readWithinWorkspace(
      this.database,
      command.workspaceId,
      async (database) => {
        const favoriteRows = await sql<TodayRow>`
      select note.id::text, 'note'::text as kind, null::text as summary,
        null::text as activity_type, note.body, note.is_favorited,
        jsonb_build_array(jsonb_build_object(
          'id', person.id::text,
          'name', ${sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))}
        )) as participants,
        ${instantColumn("note.created_at")} as happened_at,
        ${instantColumn("note.updated_at")} as updated_at
      from crm.notes note
      join crm.people person on person.id = note.person_id
        and person.workspace_id = note.workspace_id
        and person.deleted_at is null
      where note.workspace_id = ${command.workspaceId}::uuid
        and note.is_favorited = true
      order by note.created_at desc, note.id desc
      limit ${command.favoriteLimit}
    `.execute(database);
        return {
          items: favoriteRows.rows.flatMap((row) => {
            const mapped = item(row);
            return mapped?.kind === "note" ? [mapped] : [];
          }),
          status: "ready",
        };
      },
    );
  }
}
