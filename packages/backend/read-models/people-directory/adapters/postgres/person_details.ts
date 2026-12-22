/**
 * What the rows of one directory page say of each person beyond who they are:
 * their description, their work, when they were last in contact, their
 * stay-in-touch cadence, and the one nearest thing coming up.
 *
 * It is asked only about people a page already lists, so nobody outside the
 * page is read. Days are the member's own: `today` is their calendar date, and
 * `timezone` turns the time a task is due into one.
 */

import { type Kysely, sql } from "kysely";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";
import {
  importantDateTitleSql,
  importantDateYearsSql,
} from "../../../../platform/postgres/important_date.ts";
import { lastContactByPerson } from "../../../../platform/postgres/last_contact.ts";
import { pickDefined } from "../../../../platform/postgres/rows.ts";
import {
  instantColumn,
  millisecondInstantColumn,
} from "../../../../platform/postgres/timestamps.ts";
import {
  PEOPLE_DIRECTORY_COMING_UP_DAYS,
  type PeopleDirectoryDetails,
} from "../../application/list_people.ts";

interface DetailsRow {
  readonly cadence: PeopleDirectoryDetails["cadence"] | null;
  readonly coming_up: PeopleDirectoryDetails["comingUp"] | null;
  readonly description: string | null;
  readonly id: string;
  readonly last_contact_at: string | null;
  readonly occupation: PeopleDirectoryDetails["occupation"] | null;
}

/**
 * The details of each of `personIds`, by person identifier. `database` is the
 * caller's workspace-scoped transaction.
 */
export async function personDetailsOf(
  database: Kysely<ApplicationDatabase>,
  command: {
    readonly memberId: string;
    readonly personIds: readonly string[];
    readonly timezone: string;
    readonly today: string;
    readonly workspaceId: string;
  },
): Promise<ReadonlyMap<string, PeopleDirectoryDetails>> {
  const { memberId, personIds, timezone, today, workspaceId } = command;
  if (personIds.length === 0) return new Map();
  const found = await sql<DetailsRow>`
    with hidden as (
      -- A section with no row of its own is shown.
      select coalesce(bool_or(module.key = 'tasks'), false) as tasks,
        coalesce(bool_or(module.key = 'work'), false) as work
      from crm.workspace_profile_modules module
      where module.workspace_id = ${workspaceId}::uuid and not module.is_active
    ), calendar as (
      -- Enumerating the days skips 29 February in a year without one, as
      -- Today does, rather than moving it to another day.
      select ${today}::date + ahead as falls_on
      from generate_series(0, ${PEOPLE_DIRECTORY_COMING_UP_DAYS}::int) ahead
    )
    select person.id::text, person.description,
      ${millisecondInstantColumn("last_contact.contacted_at")}
        as last_contact_at,
      case when cadence.id is not null then jsonb_build_object(
        'intervalCount', cadence.interval_count,
        'intervalUnit', cadence.interval_unit,
        'nextDueAt', ${instantColumn("cadence.next_due_at")}
      ) end as cadence,
      occupation.held as occupation, coming_up.item as coming_up
    from hidden
    join crm.people person on person.workspace_id = ${workspaceId}::uuid
      and person.id = any(${personIds}::uuid[])
    left join ${lastContactByPerson(workspaceId, personIds)} last_contact
      on last_contact.person_id = person.id
    left join crm.stay_in_touch_cadences cadence
      on cadence.person_id = person.id
      and cadence.workspace_id = ${workspaceId}::uuid
      and cadence.is_active and cadence.next_due_at is not null
    left join lateral (
      select jsonb_strip_nulls(jsonb_build_object(
        'organizationName', organization.name, 'title', occupation.title
      )) as held
      from crm.person_occupations occupation
      left join crm.organizations organization
        on organization.id = occupation.organization_id
        and organization.workspace_id = ${workspaceId}::uuid
      where occupation.person_id = person.id
        and occupation.workspace_id = ${workspaceId}::uuid
        and occupation.is_current and not hidden.work
      order by occupation.start_on desc nulls last,
        occupation.created_at desc, occupation.id
      limit 1
    ) occupation on true
    left join lateral (
      -- The nearest of each kind, then the nearest of those: the earliest day,
      -- and on one day a task, then a date, then a reminder.
      select nearest.item
      from (
        (select (task.due_at at time zone ${timezone})::date as falls_on,
          0 as rank,
          jsonb_build_object(
            'dueAt', ${instantColumn("task.due_at")},
            'kind', 'task', 'title', task.title
          ) as item
        from crm.tasks task
        where task.person_id = person.id
          and task.workspace_id = ${workspaceId}::uuid
          and task.status = 'open' and task.deleted_at is null
          and task.due_at is not null and not hidden.tasks
        order by task.due_at, task.id
        limit 1)
        union all
        (select calendar.falls_on, 1,
          jsonb_strip_nulls(jsonb_build_object(
            'dateKind', person_date.kind, 'kind', 'important-date',
            'occursOn', calendar.falls_on::text,
            'title', ${sql.raw(importantDateTitleSql("person_date"))},
            'years', ${
    sql.raw(importantDateYearsSql("person_date", "calendar.falls_on"))
  }
          ))
        from crm.person_dates person_date
        join calendar
          on extract(month from calendar.falls_on) = person_date.month
          and extract(day from calendar.falls_on) = person_date.day
          and (person_date.year is null
            or person_date.year <= extract(year from calendar.falls_on))
        where person_date.person_id = person.id
          and person_date.workspace_id = ${workspaceId}::uuid
          and person_date.precision in ('full', 'month_day')
        order by calendar.falls_on, person_date.id
        limit 1)
        union all
        (select occurrence.occurs_on, 2,
          jsonb_build_object(
            'kind', 'reminder', 'occursOn', occurrence.occurs_on::text,
            'title', coalesce(occurrence.title_snapshot, reminder.title,
              'Reminder')
          )
        from crm.reminders reminder
        join crm.reminder_occurrences occurrence
          on occurrence.reminder_id = reminder.id
          and occurrence.workspace_id = ${workspaceId}::uuid
          and occurrence.member_id = ${memberId}::uuid
          and occurrence.status = 'pending'
          and occurrence.occurs_on between ${today}::date
            and ${today}::date + ${PEOPLE_DIRECTORY_COMING_UP_DAYS}::int
        where reminder.person_id = person.id
          and reminder.workspace_id = ${workspaceId}::uuid
          -- A date, a life event, and a task speak for themselves, and a
          -- cadence's reminder is the cadence.
          and reminder.target_kind in ('custom', 'person')
          and reminder.is_active and reminder.deleted_at is null
          and not exists (
            select 1 from crm.stay_in_touch_cadences kept
            where kept.reminder_id = reminder.id and kept.is_active
          )
        order by occurrence.occurs_on, occurrence.id
        limit 1)
      ) nearest
      order by nearest.falls_on, nearest.rank
      limit 1
    ) coming_up on true
  `.execute(database);
  return new Map(
    found.rows.map((row) => [
      row.id,
      pickDefined({
        cadence: row.cadence,
        comingUp: row.coming_up,
        description: row.description?.trim(),
        lastContactAt: row.last_contact_at,
        occupation: row.occupation,
      }),
    ]),
  );
}
