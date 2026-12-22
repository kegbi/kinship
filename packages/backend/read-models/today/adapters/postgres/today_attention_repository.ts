import { readWithinWorkspace } from "../../../../platform/postgres/transactions.ts";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";
import {
  importantDateTitleSql,
  importantDateYearsSql,
} from "../../../../platform/postgres/important_date.ts";
import { lastContactOf } from "../../../../platform/postgres/last_contact.ts";
import { memberTimeZone } from "../../../../platform/postgres/member_time_zone.ts";
import { personAvatarsOf } from "../../../../platform/postgres/person_avatar.ts";
import { personDisplayNameSql } from "../../../../platform/postgres/person_display.ts";
import { pickDefined } from "../../../../platform/postgres/rows.ts";
import { instantColumn } from "../../../../platform/postgres/timestamps.ts";
import {
  avatarDescriptor,
  UNNAMED_PERSON,
} from "../../../../modules/people/public.ts";
import type { CadenceUnit } from "../../../../modules/planning/public.ts";
import type {
  TodayAttentionItem,
  TodayAttentionRepository,
} from "../../application/get_today_attention.ts";
import { todayAttentionWindow } from "../../application/get_today_attention.ts";

/** What only a cadence says, as its arm builds it. */
interface CadenceDetail {
  readonly intervalCount: number;
  readonly intervalUnit: CadenceUnit;
}

/** What only an important date says, as its arm builds it. */
interface DateDetail {
  readonly dateKind: string;
  readonly years?: number;
}

type ReminderItem = Extract<TodayAttentionItem, { readonly kind: "reminder" }>;

interface ItemRow {
  readonly archived: boolean | null;
  readonly channel: "email" | "in_app" | null;
  readonly detail: CadenceDetail | DateDetail | null;
  readonly due_at: string | null;
  readonly id: string | null;
  readonly kind: TodayAttentionItem["kind"] | null;
  readonly occurs_on: string | null;
  readonly person_id: string | null;
  readonly person_name: string | null;
  readonly reminder_status: ReminderItem["reminderStatus"] | null;
  readonly title: string | null;
  readonly unavailable: boolean | null;
}

/** The columns every attention arm lists, in order. */
const ARM_COLUMNS = sql.raw(
  "id, kind, title, due_at, occurs_on, reminder_status, channel, " +
    "person_id, source_order, source_id, archived, unavailable, person_name, " +
    "detail",
);

/** How far back among a member's shown reminders today's are looked for. */
const SHOWN_LIMIT = 200;

export class PostgresTodayAttentionRepository
  implements TodayAttentionRepository {
  constructor(private readonly database: Kysely<ApplicationDatabase>) {}

  async getSnapshot(
    command: Parameters<TodayAttentionRepository["getSnapshot"]>[0],
  ) {
    return await readWithinWorkspace(
      this.database,
      command.workspaceId,
      async (transaction) => {
        const timezone = await memberTimeZone(transaction, command);
        const window = todayAttentionWindow(command.now, timezone);
        const bucket = (dueAt: RawBuilder<unknown>) =>
          sql`case when ${dueAt} < ${window.todayStart} then 'overdue'
            when ${dueAt} < ${window.tomorrowStart} then 'today'
            when ${dueAt} < ${window.nextSevenDaysEnd} then 'next'
            else 'upcoming' end`;
        const shown = (dueAt: RawBuilder<unknown>) =>
          sql`case when ${bucket(dueAt)} = 'upcoming'
            then ${command.upcomingLimit}::bigint
            else ${command.perAttentionGroupLimit}::bigint end`;
        // What was shown already gives way to what still waits.
        const attentionOrder = (row: RawBuilder<unknown>) =>
          sql`coalesce(${row}.reminder_status, '') = 'sent', ${row}.due_at,
            lower(coalesce(${row}.person_name, ${row}.title)),
            ${row}.kind, ${row}.id`;
        // One arm's items, cut to as many of each bucket as Today shows,
        // ranked as the merged list is. An arm's ids are its own, so the
        // merged list's top of each bucket is always among its arms' tops.
        const limitedArm = (arm: RawBuilder<unknown>) =>
          sql`(select ${ARM_COLUMNS} from (
            select source.*, row_number() over (
              partition by ${bucket(sql`source.due_at`)}
              order by ${attentionOrder(sql`source`)}
            ) as arm_position
            from (${arm}) as source (${ARM_COLUMNS})
          ) candidate
          where candidate.arm_position <= ${shown(sql`candidate.due_at`)})`;
        const result = await sql<ItemRow>`
      with authorized as (
        select ${command.workspaceId}::uuid as id
      ), calendar as (
        -- Calendar events are independent of notification definitions, leads,
        -- channels and delivery state. Enumerating valid dates also skips Feb 29
        -- in non-leap years without normalizing it into a different day.
        select ${window.date}::date + offset_day as occurs_on
        from generate_series(0, 30) offset_day
      ), reminder_source (${ARM_COLUMNS}) as (
        select case when reminder.target_kind = 'task' then target_task.id
            else occurrence.id end,
          case reminder.target_kind when 'task' then 'task' else 'reminder' end,
          coalesce(case when occurrence.status = 'sent' then reminder.title end,
            occurrence.title_snapshot, reminder.title, target_task.title,
            target_event.name, target_date.label, 'Reminder'),
          effective.due_at,
          occurrence.occurs_on, occurrence.status, occurrence.channel,
          target_person.id as person_id,
          1::int, occurrence.id,
          target_person.archived_at is not null,
          target_person.id is not null and target_person.deleted_at is not null,
          case when target_person.id is null then null
            when target_person.deleted_at is not null then 'Deleted/Unavailable person'
            else ${
          sql.raw(personDisplayNameSql(UNNAMED_PERSON, "target_person"))
        } end, null::jsonb
        from authorized join crm.reminders reminder on reminder.workspace_id = authorized.id
        join (
          -- One row per occurrence: a member on 'both' has an in-app and an
          -- email row for it. Attention is listed first, then failure, then
          -- in-app. An email row is listed only when it failed or needs
          -- attention (REL-059), since in-app already shows pending work.
          -- The 30-day bound is applied here, before the sort, so the
          -- member's window of future occurrences is not ranked only to be
          -- dropped (REL-088). The copies of one occurrence share their
          -- delivery time, and a retry's next attempt is later still, so
          -- the bound never trades a listed winner for a hidden one.
          select distinct on (delivery.reminder_id, delivery.occurs_on,
              coalesce(delivery.lead_time_days, -1)) delivery.*
          from (
            select waiting.* from crm.reminder_occurrences waiting
            where waiting.member_id = ${command.memberId}::uuid
              and (waiting.channel = 'in_app' or (waiting.channel = 'email'
                and waiting.status in ('failed','manual_attention')))
              and waiting.status in ('pending','retry','failed','manual_attention')
              and (waiting.status <> 'retry' or waiting.next_attempt_at is not null)
              and case when waiting.status = 'retry' then waiting.next_attempt_at
                else waiting.deliver_at end < ${window.thirtyDaysEnd}
            union all
            -- Being shown does not take a reminder off its own day: it stays
            -- until the day is over, or until its member dismisses a copy of
            -- it that did not arrive. An advance notice has said its thing,
            -- since the day it is for lists the reminder again. The newest
            -- ones come from the member's feed index, in its own order: under
            -- row-level security a bound on the time would read them all.
            select shown.* from (
              select newest.* from crm.reminder_occurrences newest
              where newest.member_id = ${command.memberId}::uuid
                and newest.channel = 'in_app' and newest.status = 'sent'
                and newest.visible_at is not null
              order by date_trunc('milliseconds',
                  newest.visible_at at time zone 'UTC') desc, newest.id desc
              limit ${SHOWN_LIMIT}
            ) shown
            where shown.deliver_at >= ${window.todayStart}
              and shown.occurs_on = ${window.date}::date
              and coalesce(shown.lead_time_days, 0) = 0
              and not exists (select 1 from crm.reminder_occurrences dismissed
                where dismissed.reminder_id = shown.reminder_id
                  and dismissed.member_id = shown.member_id
                  and dismissed.occurs_on = shown.occurs_on
                  and coalesce(dismissed.lead_time_days, -1)
                    = coalesce(shown.lead_time_days, -1)
                  and dismissed.status = 'skipped')
          ) delivery
          order by delivery.reminder_id, delivery.occurs_on,
            coalesce(delivery.lead_time_days, -1),
            case delivery.status when 'manual_attention' then 0
              when 'failed' then 1 else 2 end,
            delivery.channel = 'email', delivery.id
        ) occurrence on occurrence.reminder_id = reminder.id
        cross join lateral (select case when occurrence.status = 'retry'
          then occurrence.next_attempt_at else occurrence.deliver_at end as due_at) effective
        left join crm.tasks target_task on target_task.id = reminder.task_id
          and target_task.workspace_id = authorized.id
        left join crm.person_dates target_date on target_date.id = reminder.person_date_id
        left join crm.people date_person on date_person.id = target_date.person_id
          and date_person.workspace_id = authorized.id
        left join crm.life_events target_event on target_event.id = reminder.life_event_id
          and target_event.workspace_id = authorized.id
        left join crm.people event_person on event_person.id = target_event.person_id
          and event_person.workspace_id = authorized.id
        left join crm.people target_person on target_person.id = case reminder.target_kind
          when 'task' then target_task.person_id
          when 'person_date' then date_person.id
          when 'life_event' then event_person.id
          else reminder.person_id end and target_person.workspace_id = authorized.id
        where reminder.is_active and reminder.deleted_at is null
          -- Event delivery failures remain actionable operational reminders;
          -- their delivery schedule never populates the calendar previews.
          and (reminder.target_kind not in ('person_date', 'life_event') or
            (occurrence.status in ('failed', 'manual_attention')
              and effective.due_at < ${window.tomorrowStart}))
          -- A task that its reminder was shown for is listed when it is due,
          -- and a reminder that was moved since, on its new day.
          and (occurrence.status <> 'sent' or (reminder.target_kind <> 'task'
            and (reminder.recurrence_unit <> 'none'
              or reminder.anchor_on = occurrence.occurs_on)))
          and case reminder.target_kind
            when 'task' then target_task.id is not null and target_task.status = 'open'
              and target_task.deleted_at is null
            when 'person_date' then target_date.id is not null
              and date_person.id is not null and date_person.deleted_at is null
            when 'life_event' then target_event.id is not null
              and event_person.id is not null and event_person.deleted_at is null
            when 'person' then target_person.id is not null
              and target_person.deleted_at is null
            else reminder.target_kind = 'custom' and
              (reminder.person_id is null or (target_person.id is not null and target_person.deleted_at is null))
          end
          and not exists (select 1 from crm.stay_in_touch_cadences cadence
            where cadence.reminder_id = reminder.id and cadence.is_active)
      ), task_source as (
        -- A task its own reminder brings forward is one item: it is listed
        -- once, at the earlier time, before any arm is cut to its buckets.
        -- Every other arm's ids are its own, so no other item repeats.
        select distinct on (candidate.id) candidate.* from (
        select task.id, 'task'::text as kind, task.title, task.due_at,
          null::date as occurs_on, null::text as reminder_status,
          null::text as channel, person.id as person_id,
          0::int as source_order, task.id as source_id,
          person.archived_at is not null as archived,
          person.id is not null and person.deleted_at is not null as unavailable,
          case when person.id is null then null
            when person.deleted_at is not null then 'Deleted/Unavailable person'
            else ${
          sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))
        } end as person_name, null::jsonb as detail
        from authorized join crm.tasks task on task.workspace_id = authorized.id
        left join crm.people person on person.id = task.person_id
          and person.workspace_id = authorized.id
        where task.status = 'open' and task.deleted_at is null
          and task.due_at is not null and task.due_at < ${window.thirtyDaysEnd}
          union all
          select * from reminder_source where kind = 'task'
        ) candidate
        order by candidate.id, candidate.due_at, candidate.source_order,
          candidate.source_id
      ), projection as (
        ${limitedArm(sql`select * from task_source`)}
        union all
        ${
          limitedArm(sql`select * from reminder_source where kind = 'reminder'`)
        }
        union all
        ${
          limitedArm(sql`
        select person_date.id, 'important-date',
          ${sql.raw(importantDateTitleSql("person_date"))},
          calendar.occurs_on::timestamp at time zone ${timezone},
          calendar.occurs_on, null::text, null::text,
          person.id, 0::int, person_date.id, person.archived_at is not null,
          false, ${sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))},
          jsonb_strip_nulls(jsonb_build_object('dateKind', person_date.kind,
            'years', ${
            sql.raw(importantDateYearsSql("person_date", "calendar.occurs_on"))
          }))
        from authorized join crm.people person on person.workspace_id = authorized.id
        join crm.person_dates person_date on person_date.person_id = person.id
        join calendar on extract(month from calendar.occurs_on) = person_date.month
          and extract(day from calendar.occurs_on) = person_date.day
          and (person_date.year is null or person_date.year <= extract(year from calendar.occurs_on))
        where person.deleted_at is null and person_date.precision in ('full', 'month_day')`)
        }
        union all
        ${
          limitedArm(sql`
        select event.id, 'life-event', coalesce(event.name, 'Life event'),
          calendar.occurs_on::timestamp at time zone ${timezone},
          calendar.occurs_on, null::text, null::text,
          person.id, 0::int, event.id, person.archived_at is not null,
          false, ${sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))},
          null::jsonb
        from authorized join crm.life_events event on event.workspace_id = authorized.id
        join crm.people person on person.id = event.person_id
          and person.workspace_id = authorized.id
        join calendar on (event.year = extract(year from calendar.occurs_on)
          and event.month = extract(month from calendar.occurs_on)
          and event.day = extract(day from calendar.occurs_on))
          or (event.year is null and event.month is null and event.day is null
            and (event.happened_at at time zone ${timezone})::date = calendar.occurs_on)
        where person.deleted_at is null and event.precision = 'full'`)
        }
        union all
        ${
          limitedArm(sql`
        select cadence.id, 'cadence', 'Reconnect with ' || ${
            sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))
          },
          cadence.next_due_at, null::date, null::text, null::text,
          person.id, 2::int, cadence.id, person.archived_at is not null, false,
          ${sql.raw(personDisplayNameSql(UNNAMED_PERSON, "person"))},
          jsonb_build_object('intervalCount', cadence.interval_count,
            'intervalUnit', cadence.interval_unit)
        from authorized join crm.people person on person.workspace_id = authorized.id
        join crm.stay_in_touch_cadences cadence on cadence.person_id = person.id
        where cadence.is_active and cadence.next_due_at is not null
          and cadence.next_due_at < ${window.thirtyDaysEnd}
          and person.deleted_at is null`)
        }
      ), ranked as (
        select projection.*, ${bucket(sql`projection.due_at`)} as bucket,
          row_number() over (
            partition by ${bucket(sql`projection.due_at`)}
            order by ${attentionOrder(sql`projection`)}
          ) as position
        from projection
      )
      select id::text, kind, title, ${instantColumn("due_at")} as due_at,
        occurs_on::text, reminder_status, channel,
        person_id::text, archived, unavailable, person_name, detail
      from ranked where position <= case when bucket = 'upcoming'
        then ${command.upcomingLimit}::bigint
        else ${command.perAttentionGroupLimit}::bigint end
      union all select null, null, null, null, null, null, null, null, null,
        null, null, null
        from authorized
    `.execute(transaction);
        if (result.rows.length === 0) return { status: "forbidden" as const };
        // Only the people listed are asked about, after every limit.
        const avatars = await personAvatarsOf(
          transaction,
          command.workspaceId,
          result.rows.flatMap((row) =>
            row.person_id && !row.unavailable ? [row.person_id] : []
          ),
        );
        const contacted = await lastContactOf(
          transaction,
          command.workspaceId,
          result.rows.flatMap((row) =>
            row.kind === "cadence" && row.person_id ? [row.person_id] : []
          ),
        );
        const items = result.rows.flatMap((row): TodayAttentionItem[] => {
          if (!row.id || !row.kind || !row.title || !row.due_at) return [];
          const person = row.person_id && row.person_name
            ? {
              archived: row.archived === true,
              ...(row.unavailable ? { unavailable: true } : {
                avatar: avatarDescriptor(
                  row.person_id,
                  avatars.get(row.person_id),
                ),
              }),
              id: row.person_id,
              name: row.person_name,
            }
            : undefined;
          if (row.kind === "task") {
            return [{
              dueAt: row.due_at,
              id: row.id,
              kind: row.kind,
              ...(person ? { person } : {}),
              title: row.title,
            }];
          }
          if (row.kind === "cadence" && person) {
            return [{
              ...row.detail as CadenceDetail,
              dueAt: row.due_at,
              id: row.id,
              kind: row.kind,
              ...pickDefined({ lastContactedAt: contacted.get(person.id) }),
              person,
              title: row.title,
            }];
          }
          if (
            (row.kind === "important-date" || row.kind === "life-event") &&
            row.occurs_on
          ) {
            const event = {
              dueAt: row.due_at,
              id: row.id,
              occursOn: row.occurs_on,
              ...(person ? { person } : {}),
              title: row.title,
            };
            return [
              row.kind === "life-event" ? { ...event, kind: row.kind } : {
                ...row.detail as DateDetail,
                ...event,
                kind: row.kind,
              },
            ];
          }
          return row.kind === "reminder" &&
              row.occurs_on && row.channel && row.reminder_status
            ? [{
              channel: row.channel,
              dueAt: row.due_at,
              id: row.id,
              kind: row.kind,
              occursOn: row.occurs_on,
              ...(person ? { person } : {}),
              reminderStatus: row.reminder_status,
              title: row.title,
            }]
            : [];
        });
        return { items, status: "ready" as const, timezone };
      },
      { isolation: "repeatable read" },
    );
  }
}
