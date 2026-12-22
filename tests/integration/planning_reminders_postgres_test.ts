/**
 * Reminders (split from `planning_postgres_test.ts`, GAP-035): replay-safe
 * delivery and tenancy, occurrence replenishment and projection, important
 * dates, member scope, and cursor paging.
 *
 * Its final test closes the app and pools it loaded from
 * `planning.test-helper.ts`.
 */

import { writeWithinWorkspace } from "../../packages/backend/platform/postgres/transactions.ts";
import {
  createReminderDeliveryWorker,
  reminderDeliveryAuditFrom,
} from "../../packages/backend/modules/planning/public.ts";
import { InAppReminderDelivery } from "../../packages/backend/modules/planning/adapters/in_app/reminder_delivery.ts";
import { PostgresAuditEventRecorder } from "../../packages/backend/modules/governance/adapters/postgres/audit_event_recorder.ts";
import {
  PostgresInAppReminderEffectStore,
  refreshLeadNotices,
} from "../../packages/backend/modules/planning/adapters/postgres/reminder_repository.ts";
import { TOP_UP_CHUNK_ROWS } from "../../packages/backend/modules/planning/domain/delivery_rules.ts";
import { assert, assertEquals } from "../../packages/backend/testing/assert.ts";
import {
  type CreatedReminder,
  createPerson,
  createReminder,
  databaseUrl,
  deliveryConnection,
  deliveryRepository,
  deliveryTransaction,
  DurableFakeProvider,
  type Fixture,
  futureReminderAnchor,
  register,
  request,
  signInTo,
  sql,
} from "./planning.test-helper.ts";
import { closeResources } from "./planning.test-helper.ts";
import {
  addMembership,
  clearStartingLists,
  holdRows,
  openSql,
  waitingBehind,
} from "../support/database.ts";

Deno.test("PLANNING-002 reminder fixture remains future at the UTC date boundary", () => {
  const now = Temporal.Instant.from("2026-08-22T23:02:00Z");
  const anchor = futureReminderAnchor(now);
  const deliverAt = Temporal.ZonedDateTime.from(
    `${anchor}T09:00[Pacific/Kiritimati]`,
  ).toInstant();
  assert(
    Temporal.Instant.compare(deliverAt, now) > 0,
    `${deliverAt} must remain future from ${now}`,
  );
});

Deno.test("PLANNING-002 PostgreSQL keeps reminder delivery, tenancy, cadence, and audit replay-safe", async () => {
  const suffix = crypto.randomUUID();
  const fixture = await register(
    `reminder-${suffix}@example.test`,
    "Reminder planning",
  );
  const foreign = await register(
    `reminder-foreign-${suffix}@example.test`,
    "Foreign reminders",
  );
  const personId = await createPerson(fixture, "Reminder person");
  const otherPersonId = await createPerson(fixture, "Other reminder person");
  const foreignPersonId = await createPerson(foreign, "Foreign person");
  const forbidden = await request(fixture, "/api/v1/reminders", "POST", {
    anchorOn: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    personId: foreignPersonId,
    recurrenceInterval: 1,
    recurrenceUnit: "none",
    requestId: crypto.randomUUID(),
    sendTime: "09:00",
    title: "Cross tenant",
  });
  assert(
    forbidden.status === 404,
    "cross-workspace reminder person was accepted",
  );

  const cadenceRequestId = crypto.randomUUID();
  const cadencePayload = {
    intervalCount: 1,
    intervalUnit: "month",
    personId,
    requestId: cadenceRequestId,
  };
  const cadence = await request(
    fixture,
    "/api/v1/stay-in-touch-cadences",
    "POST",
    cadencePayload,
  );
  assert(cadence.status === 201, "stay-in-touch cadence created");
  assert(
    (await request(
      fixture,
      "/api/v1/stay-in-touch-cadences",
      "POST",
      cadencePayload,
    )).status === 201,
    "same cadence request did not replay",
  );
  assert(
    (await request(
      fixture,
      "/api/v1/stay-in-touch-cadences",
      "POST",
      { ...cadencePayload, intervalCount: 2 },
    )).status === 409,
    "changed cadence request replay was accepted",
  );
  assert(
    (await request(
      fixture,
      "/api/v1/stay-in-touch-cadences",
      "POST",
      { ...cadencePayload, personId: otherPersonId },
    )).status === 409,
    "cross-person cadence request reuse was accepted",
  );
  // It hears only of contact later than its creation, so that is set back.
  await sql`
    update crm.stay_in_touch_cadences set
      created_at = now() - interval '2 hours',
      next_due_at = now() - interval '1 day'
    where person_id = ${personId}::uuid
  `;
  const attention = await request(fixture, "/api/v1/today/attention");
  const attentionBody = await attention.json() as {
    readonly attention: {
      readonly overdue: readonly {
        readonly id: string;
        readonly kind: string;
      }[];
    };
  };
  assert(
    attention.status === 200 &&
      attentionBody.attention.overdue.some((item) => item.kind === "cadence"),
    "due cadence was absent from unified Today attention",
  );
  const [cadenceAudit] = await sql<{ readonly count: number }[]>`
    select count(*)::int as count from crm.audit_events
    where workspace_id = ${fixture.workspaceId}::uuid
      and action = 'planning.reminder-cadence-created'
  `;
  assert(cadenceAudit?.count === 1, "cadence replay duplicated audit evidence");
  const [cadenceBefore] = await sql<{
    last_contacted_at: string | null;
    next_due_at: string;
    updated_at: string;
  }[]>`
    select last_contacted_at::text, next_due_at::text, updated_at::text
    from crm.stay_in_touch_cadences where person_id = ${personId}::uuid
  `;
  assert(cadenceBefore, "cadence persistence missing");
  const oldActivity = {
    happenedAt: new Date(Date.now() - 86_400_000).toISOString(),
    kind: "activity",
    participantIds: [personId],
    requestId: crypto.randomUUID(),
    summary: "Older imported contact",
  };
  assert(
    (await request(fixture, "/api/v1/interactions", "POST", oldActivity))
      .status === 201,
    "older activity recorded",
  );
  const [afterOld] = await sql<{
    last_contacted_at: string | null;
    next_due_at: string;
    updated_at: string;
  }[]>`
    select last_contacted_at::text, next_due_at::text, updated_at::text
    from crm.stay_in_touch_cadences where person_id = ${personId}::uuid
  `;
  assert(
    afterOld?.last_contacted_at === cadenceBefore.last_contacted_at &&
      afterOld?.next_due_at === cadenceBefore.next_due_at &&
      afterOld?.updated_at === cadenceBefore.updated_at,
    "older interaction regressed cadence",
  );
  const newerHappenedAt = new Date(Date.now() - 3_600_000).toISOString();
  const newerActivity = {
    happenedAt: newerHappenedAt,
    kind: "activity",
    participantIds: [personId],
    requestId: crypto.randomUUID(),
    summary: "Current contact",
  };
  assert(
    (await request(fixture, "/api/v1/interactions", "POST", newerActivity))
      .status === 201,
    "newer activity recorded",
  );
  const [afterNew] = await sql<{
    last_contacted_at: string | null;
    next_due_at: string;
    updated_at: string;
  }[]>`
    select last_contacted_at::text, next_due_at::text, updated_at::text
    from crm.stay_in_touch_cadences where person_id = ${personId}::uuid
  `;
  const replayActivity = {
    ...newerActivity,
    requestId: crypto.randomUUID(),
  };
  assert(
    (await request(fixture, "/api/v1/interactions", "POST", replayActivity))
      .status === 201,
    "equivalent contact replay recorded",
  );
  const [afterReplay] = await sql<{
    last_contacted_at: string | null;
    next_due_at: string;
    updated_at: string;
  }[]>`
    select last_contacted_at::text, next_due_at::text, updated_at::text
    from crm.stay_in_touch_cadences where person_id = ${personId}::uuid
  `;
  assert(
    afterNew !== undefined && afterReplay !== undefined &&
      afterNew.last_contacted_at !== null &&
      Date.parse(afterNew.last_contacted_at) === Date.parse(newerHappenedAt) &&
      afterReplay?.next_due_at === afterNew.next_due_at &&
      afterReplay.updated_at === afterNew.updated_at,
    `new/replayed interaction did not advance cadence monotonically: ${
      JSON.stringify({ afterNew, afterReplay, newerHappenedAt })
    }`,
  );

  const provider = new DurableFakeProvider();
  const worker = createReminderDeliveryWorker({
    audit: reminderDeliveryAuditFrom(new PostgresAuditEventRecorder()),
    clock: { now: () => new Date() },
    provider,
    repository: deliveryRepository,
    transaction: deliveryTransaction,
  });
  const ambiguous = await createReminder(fixture, personId, "Ambiguous effect");
  const ambiguousOccurrence = ambiguous.nextOccurrence!.id;
  const inheritedTimezone = await request(
    fixture,
    "/api/v1/settings/workspace",
    "PUT",
    {
      defaultLocale: "en",
      defaultReminderTime: "09:00",
      defaultTimezone: "Europe/Belgrade",
      name: "Reminder workspace",
    },
  );
  const [inheritedRegenerated] = await sql<{ readonly deliver_at: string }[]>`
    select deliver_at::text from crm.reminder_occurrences
    where id = ${ambiguousOccurrence}::uuid
  `;
  assert(
    inheritedTimezone.status === 200 && inheritedRegenerated &&
      Date.parse(inheritedRegenerated.deliver_at) !==
        Date.parse(ambiguous.nextOccurrence!.deliverAt),
    "workspace default timezone did not regenerate inherited occurrence",
  );
  const changedTimezone = await request(
    fixture,
    "/api/v1/settings/preferences",
    "PUT",
    {
      contactNameOrder: "given_family_nickname",
      contactSortOrder: "given_name_asc",
      fluidLayout: false,
      locale: "en",
      measurementSystem: "metric",
      temperatureScale: "celsius",
      timezone: "America/New_York",
    },
  );
  const [regenerated] = await sql<{ readonly deliver_at: string }[]>`
    select deliver_at::text from crm.reminder_occurrences
    where id = ${ambiguousOccurrence}::uuid
  `;
  assert(
    changedTimezone.status === 200 && regenerated &&
      Date.parse(regenerated.deliver_at) !==
        Date.parse(ambiguous.nextOccurrence!.deliverAt),
    "effective timezone change did not regenerate the future occurrence",
  );
  const explicitDeliverAt = regenerated.deliver_at;
  const changedDefaultWithOverride = await request(
    fixture,
    "/api/v1/settings/workspace",
    "PUT",
    {
      defaultLocale: "en",
      defaultReminderTime: "09:00",
      defaultTimezone: "Asia/Tokyo",
      name: "Reminder workspace",
    },
  );
  const [afterDefaultWithOverride] = await sql<
    { readonly deliver_at: string }[]
  >`
    select deliver_at::text from crm.reminder_occurrences
    where id = ${ambiguousOccurrence}::uuid
  `;
  assert(
    changedDefaultWithOverride.status === 200 &&
      afterDefaultWithOverride?.deliver_at === explicitDeliverAt,
    "workspace default changed an explicit member timezone occurrence",
  );
  await sql`
    update crm.reminder_occurrences set deliver_at = now() - interval '1 minute'
    where id = ${ambiguousOccurrence}::uuid
  `;
  provider.throwAfterNextEffect = true;
  const first = await worker.tick({
    maxAttempts: 3,
    owner: "integration-a",
    retryBaseMilliseconds: 1_000,
  });
  assert(
    first.claimed === 1 && first.results[0]?.status === "retry",
    "ambiguous effect did not enter retry",
  );
  await sql`
    update crm.reminder_occurrences set next_attempt_at = now() - interval '1 second'
    where id = ${ambiguousOccurrence}::uuid
  `;
  const reconciled = await worker.tick({
    maxAttempts: 3,
    owner: "integration-b",
  });
  assert(
    reconciled.claimed === 1 && reconciled.results[0]?.status === "sent",
    "ambiguous effect did not reconcile",
  );

  const duplicate = await createReminder(
    fixture,
    personId,
    "Duplicate workers",
  );
  await sql`
    update crm.reminder_occurrences set deliver_at = now() - interval '1 minute'
    where id = ${duplicate.nextOccurrence!.id}::uuid
  `;
  const concurrent = await Promise.all([
    worker.tick({ owner: "integration-c" }),
    worker.tick({ owner: "integration-d" }),
  ]);
  assert(
    concurrent.reduce((sum, result) => sum + result.claimed, 0) === 1,
    "duplicate workers claimed one occurrence twice",
  );

  const unsupported = await createReminder(fixture, personId, "Legacy email");
  await sql`
    update crm.reminder_occurrences set channel = 'email',
      deliver_at = now() - interval '1 minute'
    where id = ${unsupported.nextOccurrence!.id}::uuid
  `;
  const unsupportedClaims = await deliveryRepository.claimDue({
    leaseExpiresAt: new Date(Date.now() + 30_000),
    limit: 10,
    now: new Date(),
    owner: "unsupported-channel-check",
  });
  assert(
    unsupportedClaims.every((claim) =>
      claim.id !== unsupported.nextOccurrence!.id
    ),
    "unsupported email occurrence was claimed",
  );

  const crash = await createReminder(fixture, personId, "Process death");
  const crashOccurrence = crash.nextOccurrence!.id;
  await sql`
    update crm.reminder_occurrences set deliver_at = now() - interval '1 minute'
    where id = ${crashOccurrence}::uuid
  `;
  const [crashedClaim] = await deliveryRepository.claimDue({
    leaseExpiresAt: new Date(Date.now() + 30_000),
    limit: 1,
    now: new Date(),
    owner: "crashed-worker",
  });
  assert(
    crashedClaim?.id === crashOccurrence,
    "crashed process did not claim expected occurrence",
  );
  const durableEffects = new PostgresInAppReminderEffectStore(
    deliveryConnection.db,
    { now: () => new Date() },
  );
  const durableProvider = new InAppReminderDelivery(durableEffects);
  await durableProvider.deliver({
    idempotencyKey: crashedClaim.providerIdempotencyKey,
    occurrenceId: crashedClaim.id,
  });
  const [effectBeforeFinalize] = await sql<{
    readonly provider_effect_at: string | null;
    readonly provider_receipt: string | null;
    readonly provider_result_state: string;
    readonly status: string;
    readonly visible_at: string | null;
  }[]>`
    select status, provider_result_state, provider_receipt,
      provider_effect_at::text, visible_at::text
    from crm.reminder_occurrences where id = ${crashOccurrence}::uuid
  `;
  assert(
    effectBeforeFinalize?.status === "claimed" &&
      effectBeforeFinalize.provider_result_state === "confirmed" &&
      effectBeforeFinalize.provider_receipt !== null &&
      effectBeforeFinalize.provider_effect_at !== null &&
      effectBeforeFinalize.visible_at !== null,
    "in-app effect was not durable and visible before worker finalization",
  );
  const visiblePerson = await request(
    fixture,
    `/api/v1/people/${personId}/reminders`,
  );
  const visiblePersonBody = await visiblePerson.json() as {
    readonly reminders: readonly {
      readonly nextOccurrence?: {
        readonly id: string;
        readonly status: string;
        readonly visibleAt?: string;
      };
    }[];
  };
  const visibleToday = await request(fixture, "/api/v1/today/reminders");
  const visibleTodayBody = await visibleToday.json() as {
    readonly reminders: readonly {
      readonly id: string;
      readonly status: string;
      readonly visibleAt?: string;
    }[];
  };
  assert(
    visiblePerson.status === 200 &&
      visiblePersonBody.reminders.some((item) =>
        item.nextOccurrence?.id === crashOccurrence &&
        item.nextOccurrence.status === "claimed" &&
        item.nextOccurrence.visibleAt
      ) && visibleToday.status === 200 &&
      visibleTodayBody.reminders.some((item) =>
        item.id === crashOccurrence && item.status === "claimed" &&
        item.visibleAt
      ),
    `confirmed visible effect was hidden before worker finalization: ${
      JSON.stringify({ visiblePersonBody, visibleTodayBody })
    }`,
  );
  await sql`
    update crm.reminder_occurrences set lease_expires_at = now() - interval '1 second'
    where id = ${crashOccurrence}::uuid
  `;
  const durableWorker = createReminderDeliveryWorker({
    audit: reminderDeliveryAuditFrom(new PostgresAuditEventRecorder()),
    clock: { now: () => new Date() },
    provider: durableProvider,
    repository: deliveryRepository,
    transaction: deliveryTransaction,
  });
  const recovered = await durableWorker.tick({ owner: "integration-recovery" });
  assert(
    recovered.claimed === 1 && recovered.results[0]?.status === "sent",
    "expired lease did not recover after process death",
  );

  const deliveryProof = await sql<{
    audits: number;
    attempts: number;
    status: string;
    visible_effects: number;
  }[]>`
    select occurrence.attempt_count as attempts, occurrence.status,
      case when occurrence.provider_effect_at is not null and occurrence.visible_at is not null then 1 else 0 end as visible_effects,
      (select count(*)::int from crm.audit_events audit
       where audit.subject_id = occurrence.id
         and audit.action = 'planning.reminder-delivered') as audits
    from crm.reminder_occurrences occurrence
    where occurrence.id = ${crashOccurrence}::uuid
  `;
  assert(
    deliveryProof[0]?.status === "sent" && deliveryProof[0].attempts === 2 &&
      deliveryProof[0].audits === 1 && deliveryProof[0].visible_effects === 1 &&
      provider.effects.size === 2,
    `delivery replay proof failed: ${
      JSON.stringify(deliveryProof[0])
    }, effects=${provider.effects.size}`,
  );
  const today = await request(fixture, "/api/v1/today/reminders");
  const todayBody = await today.json() as {
    readonly reminders: readonly {
      readonly id: string;
      readonly status: string;
      readonly visibleAt?: string;
    }[];
  };
  assert(
    today.status === 200 &&
      todayBody.reminders.some((item) =>
        item.id === crashOccurrence && item.status === "sent" && item.visibleAt
      ),
    "Today did not expose delivered in-app state",
  );
});

Deno.test("PLANNING-002 PostgreSQL replenishes ninth occurrence and enforces delivery lifecycle", async () => {
  const suffix = crypto.randomUUID();
  const fixture = await register(
    `reminder-rolling-${suffix}@example.test`,
    "Rolling reminders",
  );
  const personId = await createPerson(fixture, "Rolling person");
  assert(
    (await request(fixture, "/api/v1/settings/workspace", "PUT", {
      defaultLocale: "en",
      defaultReminderTime: "02:30",
      defaultTimezone: "Europe/Belgrade",
      name: "Rolling reminders",
    })).status === 200,
    "rolling fixture timezone saved",
  );
  // Anchored tomorrow in the workspace's zone, so the eight dates the window
  // holds never depend on the day the suite runs.
  const anchorOn = Temporal.Now.plainDateISO("Europe/Belgrade").add({ days: 1 })
    .toString();
  const created = await request(fixture, "/api/v1/reminders", "POST", {
    anchorOn,
    personId,
    recurrenceInterval: 1,
    recurrenceUnit: "day",
    requestId: crypto.randomUUID(),
    sendTime: "02:30",
    title: "DST rolling reminder",
  });
  const createdBody = await created.json() as CreatedReminder;
  const reminderId = createdBody.reminder.id;
  assert(created.status === 201, "rolling reminder created");
  await sql`
    update crm.reminder_occurrences set status = 'sent', sent_at = deliver_at,
      provider_receipt = 'seed-receipt', provider_result_state = 'confirmed',
      provider_effect_at = deliver_at, visible_at = deliver_at
    where reminder_id = ${reminderId}::uuid and occurs_on = ${anchorOn}::date
  `;
  const deliveryOn = (days: number) =>
    Temporal.PlainDate.from(anchorOn).add({ days }).toZonedDateTime({
      plainTime: Temporal.PlainTime.from("02:30"),
      timeZone: "Europe/Belgrade",
    }).epochMilliseconds;
  // The worker's clock stands just after the first delivery, so seven dates
  // are ahead and the window owes exactly a ninth.
  const afterFirstDelivery = new Date(deliveryOn(0) + 150 * 60_000);
  const ninthAt = deliveryOn(8);
  const rollingWorker = createReminderDeliveryWorker({
    audit: reminderDeliveryAuditFrom(new PostgresAuditEventRecorder()),
    clock: { now: () => afterFirstDelivery },
    provider: new DurableFakeProvider(),
    repository: deliveryRepository,
    transaction: deliveryTransaction,
  });
  await Promise.all([
    rollingWorker.tick({ owner: "rolling-a" }),
    rollingWorker.tick({ owner: "rolling-b" }),
  ]);
  await rollingWorker.tick({ owner: "rolling-replay" });
  const [rolling] = await sql<{
    readonly count: number;
    readonly distinct_count: number;
    readonly ninth_at: string | null;
  }[]>`
    select count(*)::int as count,
      count(distinct (deliver_at, channel))::int as distinct_count,
      max(deliver_at)::text as ninth_at
    from crm.reminder_occurrences where reminder_id = ${reminderId}::uuid
  `;
  assert(
    rolling?.count === 9 && rolling.distinct_count === 9 &&
      rolling.ninth_at !== null &&
      Date.parse(rolling.ninth_at) === ninthAt,
    `rolling generation stopped or duplicated: ${JSON.stringify(rolling)}`,
  );
});

Deno.test("PLANNING-002 PostgreSQL excludes inactive delivery lifecycles", async () => {
  const suffix = crypto.randomUUID();
  const fixture = await register(
    `reminder-lifecycle-${suffix}@example.test`,
    "Reminder lifecycle",
  );
  const personId = await createPerson(fixture, "Lifecycle person");
  const archiveReminder = await createReminder(
    fixture,
    personId,
    "Archived lifecycle",
  );
  await sql`
    update crm.reminder_occurrences set deliver_at = now() - interval '1 minute'
    where id = ${archiveReminder.nextOccurrence!.id}::uuid
  `;
  await sql`update crm.people set archived_at = now() where id = ${personId}::uuid`;
  const archivedClaims = await deliveryRepository.claimDue({
    leaseExpiresAt: new Date(Date.now() + 30_000),
    limit: 100,
    now: new Date(),
    owner: "archived-lifecycle",
  });
  assert(
    archivedClaims.every((item) =>
      item.id !== archiveReminder.nextOccurrence!.id
    ),
    "archived person reminder was claimable",
  );
  await sql`
    update crm.people set archived_at = null, deleted_at = now()
    where id = ${personId}::uuid
  `;
  const deletedClaims = await deliveryRepository.claimDue({
    leaseExpiresAt: new Date(Date.now() + 30_000),
    limit: 100,
    now: new Date(),
    owner: "deleted-lifecycle",
  });
  assert(
    deletedClaims.every((item) =>
      item.id !== archiveReminder.nextOccurrence!.id
    ),
    "deleted person reminder was claimable",
  );
  await sql`update crm.people set deleted_at = null where id = ${personId}::uuid`;
  await sql`
    update crm.workspace_members set status = 'left', left_at = now()
    where id = ${fixture.memberId}::uuid
  `;
  const departedClaims = await deliveryRepository.claimDue({
    leaseExpiresAt: new Date(Date.now() + 30_000),
    limit: 100,
    now: new Date(),
    owner: "departed-lifecycle",
  });
  assert(
    departedClaims.every((item) =>
      item.id !== archiveReminder.nextOccurrence!.id
    ),
    "departed member reminder was claimable",
  );
  await sql`
    update crm.workspace_members set status = 'active', left_at = null
    where id = ${fixture.memberId}::uuid
  `;
  await sql`
    update crm.workspaces set status = 'suspended'
    where id = ${fixture.workspaceId}::uuid
  `;
  const inactiveWorkspaceClaims = await deliveryRepository.claimDue({
    leaseExpiresAt: new Date(Date.now() + 30_000),
    limit: 100,
    now: new Date(),
    owner: "workspace-lifecycle",
  });
  assert(
    inactiveWorkspaceClaims.every((item) =>
      item.id !== archiveReminder.nextOccurrence!.id
    ),
    "inactive workspace reminder was claimable",
  );
});

Deno.test("PLANNING-002 PostgreSQL projects one relevant occurrence from bounded history", async () => {
  const suffix = crypto.randomUUID();
  const fixture = await register(
    `reminder-projection-${suffix}@example.test`,
    "Reminder projection",
  );
  const personId = await createPerson(fixture, "Projection person");
  const reminder = await createReminder(
    fixture,
    personId,
    "Relevant occurrence",
  );
  const occurrenceId = reminder.nextOccurrence!.id;
  await sql`
    update crm.reminder_occurrences set deliver_at = now() + interval '1 day'
    where id = ${occurrenceId}::uuid
  `;
  await sql`
    insert into crm.reminder_occurrences (
      reminder_id, member_id, occurs_on, deliver_at, channel, status,
      sent_at, title_snapshot, body_snapshot, provider_receipt,
      provider_result_state, provider_effect_at, visible_at
    , workspace_id)
    select reminder_id, member_id, (current_date - generated)::date,
      now() - generated * interval '1 day', channel, 'sent',
      now() - generated * interval '1 day', title_snapshot, body_snapshot,
      'history-' || generated::text, 'confirmed',
      now() - generated * interval '1 day',
      now() - generated * interval '1 day',
        (select scope.workspace_id from crm.reminders scope where scope.id = reminder_id)
    from crm.reminder_occurrences cross join generate_series(1, 150) generated
    where id = ${occurrenceId}::uuid
  `;
  const personResponse = await request(
    fixture,
    `/api/v1/people/${personId}/reminders`,
  );
  const personBody = await personResponse.json() as {
    readonly reminders: readonly {
      readonly id: string;
      readonly nextOccurrence?: { readonly id: string };
    }[];
  };
  const todayResponse = await request(fixture, "/api/v1/today/reminders");
  const todayBody = await todayResponse.json() as {
    readonly reminders: readonly {
      readonly id: string;
      readonly title: string;
    }[];
  };
  assert(
    personResponse.status === 200 &&
      personBody.reminders.find((item) => item.id === reminder.id)
          ?.nextOccurrence?.id === occurrenceId &&
      todayResponse.status === 200 &&
      todayBody.reminders.filter((item) => item.title === "Relevant occurrence")
          .length === 1 &&
      todayBody.reminders.length < 100,
    `stale sent history dominated or expanded reminder projections: ${
      JSON.stringify({
        personBody,
        relevantToday: todayBody.reminders.filter((item) =>
          item.title === "Relevant occurrence"
        ),
        todayCount: todayBody.reminders.length,
      })
    }`,
  );
});

Deno.test("PLANNING-002 PostgreSQL projects retry authority separately from original delivery", async () => {
  const fixture = await register(
    `reminder-retry-projection-${crypto.randomUUID()}@example.test`,
    "Reminder retry projection",
  );
  const personId = await createPerson(fixture, "Retry projection person");
  const retry = await createReminder(fixture, personId, "Retry authority");
  const pending = await createReminder(fixture, personId, "Pending authority");
  await sql`
    update crm.reminder_occurrences set status = 'retry', attempt_count = 1,
      deliver_at = now() + interval '1 hour',
      next_attempt_at = now() + interval '2 days'
    where id = ${retry.nextOccurrence!.id}::uuid
  `;
  await sql`
    update crm.reminder_occurrences set status = 'pending',
      deliver_at = now() + interval '3 hours', next_attempt_at = null
    where id = ${pending.nextOccurrence!.id}::uuid
  `;
  const response = await request(fixture, "/api/v1/today/reminders");
  const body = await response.json() as {
    readonly reminders: readonly {
      readonly deliverAt: string;
      readonly id: string;
      readonly nextAttemptAt?: string;
      readonly status: string;
    }[];
  };
  const retryItem = body.reminders.find((item) =>
    item.id === retry.nextOccurrence!.id
  );
  const pendingItem = body.reminders.find((item) =>
    item.id === pending.nextOccurrence!.id
  );
  assert(
    response.status === 200 && retryItem?.status === "retry" &&
      retryItem.nextAttemptAt !== undefined &&
      retryItem.nextAttemptAt !== retryItem.deliverAt &&
      pendingItem?.status === "pending" &&
      !("nextAttemptAt" in pendingItem),
    `retry/pending schedule authority leaked: ${JSON.stringify(body)}`,
  );
});

Deno.test("PLANNING-002 PostgreSQL important dates publish one deliverable in-app occurrence", async () => {
  const fixture = await register(
    `important-date-reminder-${crypto.randomUUID()}@example.test`,
    "Important-date reminders",
  );
  const personId = await createPerson(fixture, "Important date person");
  assert(
    (await request(fixture, "/api/v1/settings/workspace", "PUT", {
      defaultLocale: "en",
      defaultReminderTime: "12:00",
      defaultTimezone: "UTC",
      name: "Important-date reminders",
    })).status === 200,
    "important-date reminder settings saved",
  );
  const date = new Date(Date.now() + 7 * 86_400_000);
  const created = await request(
    fixture,
    `/api/v1/people/${personId}/dates`,
    "POST",
    {
      day: date.getUTCDate(),
      isAgeBased: false,
      isYearApproximate: false,
      kind: "custom",
      label: "Deliverable anniversary",
      month: date.getUTCMonth() + 1,
      precision: "month_day",
    },
  );
  assert(created.status === 201, "important date created");
  const [occurrence] = await sql<{
    readonly channel: string;
    readonly id: string;
  }[]>`
    select occurrence.id::text, occurrence.channel
    from crm.reminder_occurrences occurrence
    join crm.reminders reminder on reminder.id = occurrence.reminder_id
    where reminder.person_id = ${personId}::uuid
      and reminder.target_kind = 'person_date'
      and occurrence.member_id = ${fixture.memberId}::uuid
  `;
  assert(
    occurrence?.channel === "in_app",
    `important-date publisher created unsupported channel: ${occurrence?.channel}`,
  );
  const directReminder = await createReminder(
    fixture,
    personId,
    "Direct reminder",
  );
  await sql`
    update crm.reminder_occurrences set deliver_at = now() - interval '1 day'
    where id in (${occurrence.id}::uuid, ${
    directReminder.nextOccurrence!.id
  }::uuid)
  `;
  await sql`
    insert into crm.reminder_occurrences (
      reminder_id, member_id, occurs_on, deliver_at, channel, status,
      title_snapshot, created_at, updated_at
    , workspace_id)
    select reminder_id, member_id, occurs_on,
      now() - interval '1 minute', 'email', 'pending',
      title_snapshot, now(), now(),
        (select scope.workspace_id from crm.reminders scope where scope.id = reminder_id)
    from crm.reminder_occurrences where id = ${occurrence.id}::uuid
  `;
  const attention = await request(fixture, "/api/v1/today/attention");
  interface AttentionItem {
    readonly id: string;
    readonly kind: string;
  }
  const attentionBody = await attention.json() as {
    readonly attention: {
      readonly nextSevenDays: readonly AttentionItem[];
      readonly overdue: readonly AttentionItem[];
      readonly today: readonly AttentionItem[];
    };
    readonly upcoming: readonly AttentionItem[];
  };
  const [personDate] = await sql<{ readonly id: string }[]>`
    select person_date_id::text as id from crm.reminders
    where person_id = ${personId}::uuid and target_kind = 'person_date'
  `;
  // Today lists an important date once, from the calendar and under the
  // date's own id; its delivery schedule never becomes an attention item,
  // however overdue a notice is. A direct reminder is listed by occurrence.
  const everyItem = [
    ...Object.values(attentionBody.attention).flat(),
    ...attentionBody.upcoming,
  ];
  const importantDates = everyItem.filter((item) =>
    item.kind === "important-date"
  );
  assert(
    attention.status === 200 &&
      importantDates.length === 1 && importantDates[0]?.id === personDate?.id &&
      !everyItem.some((item) => item.id === occurrence.id) &&
      attentionBody.attention.overdue.filter((item) =>
          item.kind === "reminder" &&
          item.id === directReminder.nextOccurrence!.id
        ).length === 1,
    `direct and important-date reminders were conflated, missing, or duplicated: ${
      JSON.stringify(everyItem)
    }`,
  );
  await sql`
    update crm.reminder_occurrences set deliver_at = now() + interval '1 day'
    where id = ${directReminder.nextOccurrence!.id}::uuid
  `;
  const provider = new InAppReminderDelivery(
    new PostgresInAppReminderEffectStore(
      deliveryConnection.db,
      { now: () => new Date() },
    ),
  );
  const worker = createReminderDeliveryWorker({
    audit: reminderDeliveryAuditFrom(new PostgresAuditEventRecorder()),
    clock: { now: () => new Date() },
    provider,
    repository: deliveryRepository,
    transaction: deliveryTransaction,
  });
  const delivered = await worker.tick({ owner: "important-date-worker" });
  const rows = await sql<
    { readonly channel: string; readonly status: string }[]
  >`
    select channel, status from crm.reminder_occurrences
    where reminder_id = (
      select reminder_id from crm.reminder_occurrences
      where id = ${occurrence.id}::uuid
    ) order by channel
  `;
  assert(
    delivered.claimed === 1 &&
      rows.some((row) => row.channel === "in_app" && row.status === "sent") &&
      rows.some((row) => row.channel === "email" && row.status === "pending"),
    `important-date delivery or legacy-channel safety failed: ${
      JSON.stringify({ delivered, rows })
    }`,
  );
});

Deno.test("PLANNING-002 PostgreSQL person reminder projection is member-scoped", async () => {
  const fixture = await register(
    `member-scope-${crypto.randomUUID()}@example.test`,
    "Member-scoped reminders",
  );
  const other = await register(
    `member-scope-other-${crypto.randomUUID()}@example.test`,
    "Other member workspace",
  );
  const personId = await createPerson(fixture, "Scoped reminder person");
  const reminder = await createReminder(fixture, personId, "Scoped reminder");
  const [membership] = await sql<{ readonly id: string }[]>`
    insert into crm.workspace_members (
      workspace_id, user_id, role, status, joined_at, created_at, updated_at
    ) values (
      ${fixture.workspaceId}::uuid, ${other.userId}::uuid, 'member', 'active',
      now(), now(), now()
    ) returning id::text
  `;
  assert(membership, "secondary membership created");
  const [foreignOccurrence] = await sql<{ readonly id: string }[]>`
    insert into crm.reminder_occurrences (
      reminder_id, member_id, occurs_on, deliver_at, channel, status,
      attempt_count, provider_result_state, error, title_snapshot,
      created_at, updated_at
    , workspace_id)
    select reminder_id, ${membership.id}::uuid, occurs_on,
      deliver_at - interval '1 day', channel, 'manual_attention', 1,
      'rejected', 'other member failure', title_snapshot, now(), now(),
        (select scope.workspace_id from crm.reminders scope where scope.id = reminder_id)
    from crm.reminder_occurrences where id = ${
    reminder.nextOccurrence!.id
  }::uuid
    returning id::text
  `;
  assert(foreignOccurrence, "secondary member occurrence created");
  const listed = await request(
    fixture,
    `/api/v1/people/${personId}/reminders`,
  );
  const listedBody = await listed.json() as {
    readonly reminders: readonly {
      readonly nextOccurrence?: {
        readonly id: string;
        readonly status: string;
      };
    }[];
  };
  assert(
    listed.status === 200 &&
      listedBody.reminders[0]?.nextOccurrence?.id ===
        reminder.nextOccurrence!.id &&
      listedBody.reminders[0]?.nextOccurrence?.status === "pending",
    `person reminder leaked another member state: ${
      JSON.stringify(listedBody)
    }`,
  );
});

Deno.test("PLANNING-002 a person's reminder names the date, life event, or task it follows", async () => {
  const fixture = await register(
    `follows-${crypto.randomUUID()}@example.test`,
    "Following reminders",
  );
  const { workspaceId } = fixture;
  const personId = await createPerson(fixture, "Followed person");
  await createReminder(fixture, personId, "Own");
  await sql`
    with date as (
      insert into crm.person_dates (workspace_id, person_id, kind, month, day,
        precision)
      values (${workspaceId}, ${personId}, 'birthday', 5, 4, 'month_day')
      returning id
    ), event as (
      insert into crm.life_events (workspace_id, person_id, name, precision)
      values (${workspaceId}, ${personId}, 'Moved', 'unknown') returning id
    ), task as (
      insert into crm.tasks (workspace_id, person_id, title)
      values (${workspaceId}, ${personId}, 'Call back') returning id
    )
    insert into crm.reminders (workspace_id, person_id, anchor_on, title,
      target_kind, person_date_id, life_event_id, task_id)
    select ${workspaceId}::uuid, ${personId}::uuid, current_date, made.*
    from (
      select 'Birthday', 'person_date', date.id, null::uuid, null::uuid
      from date
      union all select 'Moved', 'life_event', null, event.id, null from event
      union all select 'Call back', 'task', null, null, task.id from task
    ) made
  `;
  const listed = await request(fixture, `/api/v1/people/${personId}/reminders`);
  const { reminders } = await listed.json() as {
    readonly reminders: readonly {
      readonly follows?: string;
      readonly title: string;
    }[];
  };
  assertEquals(
    reminders.map(({ follows, title }) => `${title}: ${follows}`).sort(),
    [
      "Birthday: important-date",
      "Call back: task",
      "Moved: life-event",
      "Own: undefined",
    ],
  );
});

Deno.test("PLANNING-002 PostgreSQL preserves every important-date lead rule through rolling delivery", async () => {
  const fixture = await register(
    `important-date-leads-${crypto.randomUUID()}@example.test`,
    "Important-date lead rules",
  );
  const personId = await createPerson(fixture, "Multiple lead person");
  // Beside the seven-day rule the workspace starts with.
  await sql`
    insert into crm.reminder_rules (workspace_id, days_before)
    values (${fixture.workspaceId}::uuid, 0)
  `;
  const event = new Date(Date.now() + 30 * 86_400_000);
  const created = await request(
    fixture,
    `/api/v1/people/${personId}/dates`,
    "POST",
    {
      day: event.getUTCDate(),
      isAgeBased: false,
      isYearApproximate: false,
      kind: "custom",
      label: "Two lead anniversary",
      month: event.getUTCMonth() + 1,
      precision: "month_day",
    },
  );
  assert(created.status === 201, "important date with two rules created");
  const initial = await sql<{
    readonly deliver_on: string;
    readonly id: string;
    readonly lead_time_days: number;
    readonly occurs_on: string;
    readonly reminder_id: string;
  }[]>`
    select occurrence.id::text, occurrence.reminder_id::text,
      occurrence.occurs_on::text, occurrence.lead_time_days,
      (occurrence.deliver_at at time zone 'UTC')::date::text as deliver_on
    from crm.reminder_occurrences occurrence
    join crm.reminders reminder on reminder.id = occurrence.reminder_id
    where reminder.person_id = ${personId}::uuid
      and reminder.target_kind = 'person_date'
      and occurrence.member_id = ${fixture.memberId}::uuid
    order by occurrence.lead_time_days
  `;
  assert(
    initial.length === 2 && initial[0]?.lead_time_days === 0 &&
      initial[1]?.lead_time_days === 7 &&
      initial[0].occurs_on === initial[1].occurs_on &&
      Temporal.PlainDate.from(initial[1].deliver_on).until(
          Temporal.PlainDate.from(initial[0].deliver_on),
        ).days === 7,
    `important-date lead identities collapsed: ${JSON.stringify(initial)}`,
  );
  const reminderId = initial[0].reminder_id;
  const firstOccursOn = initial[0].occurs_on;
  const replenishAt = new Date(`${firstOccursOn}T23:59:59Z`);
  await Promise.all([
    deliveryRepository.replenish({ now: replenishAt }),
    deliveryRepository.replenish({ now: replenishAt }),
  ]);
  const rolling = await sql<{
    readonly count: number;
    readonly lead_time_days: number;
  }[]>`
    select lead_time_days, count(*)::int as count
    from crm.reminder_occurrences
    where reminder_id = ${reminderId}::uuid
      and member_id = ${fixture.memberId}::uuid
      and occurs_on > ${firstOccursOn}::date
    group by lead_time_days order by lead_time_days
  `;
  assert(
    rolling.length === 2 && rolling[0]?.lead_time_days === 0 &&
      rolling[1]?.lead_time_days === 7 &&
      rolling[0].count === rolling[1].count && rolling[0].count > 0,
    `rolling generation lost or duplicated a lead rule: ${
      JSON.stringify(rolling)
    }`,
  );
  await sql`
    update crm.reminder_occurrences set deliver_at = now() - interval '1 minute'
    where id in (${initial[0].id}::uuid, ${initial[1].id}::uuid)
  `;
  const worker = createReminderDeliveryWorker({
    audit: reminderDeliveryAuditFrom(new PostgresAuditEventRecorder()),
    clock: { now: () => new Date() },
    provider: new InAppReminderDelivery(
      new PostgresInAppReminderEffectStore(deliveryConnection.db, {
        now: () => new Date(),
      }),
    ),
    repository: deliveryRepository,
    transaction: deliveryTransaction,
  });
  await worker.tick({ limit: 100, owner: "important-date-leads" });
  const [delivered] = await sql<{ readonly count: number }[]>`
    select count(*)::int as count from crm.reminder_occurrences
    where id in (${initial[0].id}::uuid, ${initial[1].id}::uuid)
      and status = 'sent' and provider_effect_at is not null
  `;
  assert(
    delivered?.count === 2,
    "both important-date lead rules were not delivered once",
  );
});

Deno.test("PLANNING-002 PostgreSQL always notifies an important date on the day and follows current lead rules", async () => {
  const fixture = await register(
    `important-date-day-of-${crypto.randomUUID()}@example.test`,
    "Important-date day of",
  );
  const foreign = await register(
    `important-date-day-of-foreign-${crypto.randomUUID()}@example.test`,
    "Important-date day of foreign",
  );
  const personId = await createPerson(fixture, "Day-of person");
  const nearPersonId = await createPerson(fixture, "Near day-of person");
  const foreignPersonId = await createPerson(foreign, "Foreign day-of person");
  // Both workspaces start with a seven-day notice; it must add to the day
  // itself.
  const createBirthday = async (
    caller: typeof fixture,
    subject: string,
    daysAhead: number,
  ) => {
    const event = new Date(Date.now() + daysAhead * 86_400_000);
    const created = await request(
      caller,
      `/api/v1/people/${subject}/dates`,
      "POST",
      {
        day: event.getUTCDate(),
        isAgeBased: false,
        isYearApproximate: false,
        kind: "birthday",
        month: event.getUTCMonth() + 1,
        precision: "month_day",
      },
    );
    assert(created.status === 201, "birthday with an advance rule created");
  };
  await createBirthday(fixture, personId, 60);
  await createBirthday(fixture, nearPersonId, 10);
  await createBirthday(foreign, foreignPersonId, 60);
  const pendingLeads = (subject = personId) =>
    sql<{ readonly lead_time_days: number; readonly occurs_on: string }[]>`
      select distinct occurrence.lead_time_days,
        occurrence.occurs_on::text as occurs_on
      from crm.reminder_occurrences occurrence
      join crm.reminders reminder on reminder.id = occurrence.reminder_id
      where reminder.person_id = ${subject}::uuid
        and occurrence.status = 'pending'
      order by occurs_on, occurrence.lead_time_days
    `;
  const initial = await pendingLeads();
  assert(
    JSON.stringify(initial.map((row) => row.lead_time_days)) === "[0,7]" &&
      initial[0]?.occurs_on === initial[1]?.occurs_on,
    `an advance rule replaced the day-of notification: ${
      JSON.stringify(initial)
    }`,
  );

  // A date scheduled before this rule existed holds only its advance notice;
  // changing the rules afterwards must reach it without re-saving the date.
  await sql`
    delete from crm.reminder_occurrences occurrence
    using crm.reminders reminder
    where reminder.id = occurrence.reminder_id
      and reminder.person_id = ${personId}::uuid
      and occurrence.lead_time_days = 0
  `;
  await sql`
    update crm.reminder_rules set is_active = days_before = 30
    where workspace_id = ${fixture.workspaceId}::uuid
  `;
  await deliveryRepository.replenish({ now: new Date() });
  const refreshed = await pendingLeads();
  const leads = [...new Set(refreshed.map((row) => row.lead_time_days))];
  assert(
    JSON.stringify(leads.sort((left, right) => left - right)) === "[0,30]" &&
      refreshed.some((row) =>
        row.occurs_on === initial[0]?.occurs_on && row.lead_time_days === 0
      ),
    `rolling delivery kept stale lead rules or missed the day itself: ${
      JSON.stringify(refreshed)
    }`,
  );
  // Ten days out, this year's thirty-day window has already passed.
  const near = await pendingLeads(nearPersonId);
  const nearFirst = near[0]?.occurs_on;
  assert(
    near.some((row) =>
      row.occurs_on === nearFirst && row.lead_time_days === 0
    ) &&
      !near.some((row) =>
        row.occurs_on === nearFirst && row.lead_time_days === 30
      ) &&
      near.some((row) =>
        row.occurs_on > nearFirst! && row.lead_time_days === 30
      ),
    `a passed lead window was announced late: ${JSON.stringify(near)}`,
  );
  const foreignLeads = await pendingLeads(foreignPersonId);
  assert(
    foreignLeads.some((row) => row.lead_time_days === 7) &&
      !foreignLeads.some((row) => row.lead_time_days === 30),
    `another workspace's lead rules changed its notices: ${
      JSON.stringify(foreignLeads)
    }`,
  );
});

Deno.test("[GAP-023] PostgreSQL pages a person's reminders behind a bound cursor", async () => {
  const suffix = crypto.randomUUID();
  const fixture = await register(
    `reminder-page-${suffix}@example.test`,
    "Reminder pages",
  );
  const foreign = await register(
    `reminder-page-foreign-${suffix}@example.test`,
    "Reminder pages foreign",
  );
  const personId = await createPerson(fixture, "Paged reminder person");
  const otherPersonId = await createPerson(fixture, "Other paged person");
  const foreignPersonId = await createPerson(foreign, "Foreign paged person");
  const created = [
    await createReminder(fixture, personId, "Paged one"),
    await createReminder(fixture, personId, "Paged two"),
    await createReminder(fixture, personId, "Paged three"),
  ];
  const disabled = created[0]!;
  assert(
    (await request(
      fixture,
      `/api/v1/reminders/${disabled.id}/active`,
      "PUT",
      { active: false },
    )).status === 200,
    "a paged reminder was disabled",
  );
  // Every definition shares one instant, so the page boundary is decided by
  // the active state first and then by the identifier.
  await sql`
    update crm.reminders set updated_at = '2026-08-18T10:00:00Z'
    where person_id = ${personId}::uuid
  `;
  const active = created.slice(1).map((reminder) => reminder.id).sort();
  interface Page {
    readonly reminders: readonly {
      readonly id: string;
      readonly isActive: boolean;
    }[];
    readonly nextCursor?: string;
  }
  const path = `/api/v1/people/${personId}/reminders`;
  const first = await request(fixture, `${path}?limit=2`);
  const firstBody = await first.json() as Page;
  assert(
    first.status === 200 &&
      JSON.stringify(firstBody.reminders.map((item) => item.id)) ===
        JSON.stringify(active) &&
      firstBody.nextCursor,
    "the first reminder page did not lead with the active reminders",
  );
  const cursor = encodeURIComponent(firstBody.nextCursor!);
  const second = await request(fixture, `${path}?limit=2&cursor=${cursor}`);
  const secondBody = await second.json() as Page;
  assert(
    second.status === 200 && secondBody.reminders.length === 1 &&
      secondBody.reminders[0]?.id === disabled.id &&
      secondBody.reminders[0].isActive === false && !secondBody.nextCursor,
    "the reminder continuation dropped, repeated, or reordered a reminder",
  );
  for (
    const [caller, subject, query] of [
      [fixture, otherPersonId, `cursor=${cursor}`],
      [foreign, foreignPersonId, `cursor=${cursor}`],
      [fixture, personId, "cursor=not-a-cursor"],
      [fixture, personId, "limit=51"],
    ] as const
  ) {
    const refused = await request(
      caller,
      `/api/v1/people/${subject}/reminders?${query}`,
    );
    const problem = await refused.json() as { readonly code?: string };
    assert(
      refused.status === 400 && problem.code === "reminder_query_invalid",
      `${query} against another reminder listing was answered: ${refused.status}`,
    );
  }
});

Deno.test("[AUD-W1] a lead rule saved in settings reaches every scheduled date at once", async () => {
  const fixture = await register(
    `lead-rule-inline-${crypto.randomUUID()}@example.test`,
    "Lead rule inline",
  );
  await clearStartingLists(sql, fixture.workspaceId);
  const personId = await createPerson(fixture, "Lead rule person");
  const event = new Date(Date.now() + 60 * 86_400_000);
  const created = await request(
    fixture,
    `/api/v1/people/${personId}/dates`,
    "POST",
    {
      day: event.getUTCDate(),
      isAgeBased: false,
      isYearApproximate: false,
      kind: "birthday",
      month: event.getUTCMonth() + 1,
      precision: "month_day",
    },
  );
  assert(created.status === 201, `birthday saved: ${created.status}`);
  // The window is full before the rule exists, and no worker runs after it.
  await deliveryRepository.replenish({ now: new Date() });
  const notices = async () => {
    const [row] = await sql<{
      readonly dates: number;
      readonly week_ahead: number;
    }[]>`
      select count(distinct occurrence.occurs_on) filter (
          where coalesce(occurrence.lead_time_days, 0) = 0
            and occurrence.deliver_at >= now()
        )::int as dates,
        count(*) filter (
          where occurrence.lead_time_days = 7
            and occurrence.status = 'pending'
        )::int as week_ahead
      from crm.reminder_occurrences occurrence
      join crm.reminders reminder on reminder.id = occurrence.reminder_id
      where reminder.person_id = ${personId}::uuid
    `;
    return row!;
  };
  const before = await notices();
  assert(
    before.dates === 8 && before.week_ahead === 0,
    `the window holds eight dates and no advance notice: ${
      JSON.stringify(before)
    }`,
  );
  const saved = await request(
    fixture,
    "/api/v1/settings/personalization/reminder-rules",
    "POST",
    { daysBefore: 7 },
  );
  assert(saved.status === 200, `lead rule saved: ${saved.status}`);
  const rule = (await saved.json() as {
    readonly entry: { readonly id: string; readonly updatedAt: string };
  }).entry;
  const added = await notices();
  assert(
    added.week_ahead === added.dates,
    `every scheduled date gained its advance notice: ${JSON.stringify(added)}`,
  );
  const disabled = await request(
    fixture,
    `/api/v1/settings/personalization/reminder-rules/${rule.id}`,
    "PATCH",
    { expectedUpdatedAt: rule.updatedAt, isActive: false },
  );
  assert(disabled.status === 200, `lead rule disabled: ${disabled.status}`);
  const withdrawn = await notices();
  assert(
    withdrawn.week_ahead === 0 && withdrawn.dates === 8,
    `a disabled rule's notices are withdrawn at once: ${
      JSON.stringify(withdrawn)
    }`,
  );
});

Deno.test("[AUD-W1] a lead rule's notices are inserted in bounded chunks", async () => {
  const fixture = await register(
    `lead-rule-chunks-${crypto.randomUUID()}@example.test`,
    "Lead rule chunks",
  );
  await clearStartingLists(sql, fixture.workspaceId);
  const personId = await createPerson(fixture, "Chunk person");
  const event = new Date(Date.now() + 60 * 86_400_000);
  const created = await request(
    fixture,
    `/api/v1/people/${personId}/dates`,
    "POST",
    {
      day: event.getUTCDate(),
      isAgeBased: false,
      isYearApproximate: false,
      kind: "birthday",
      month: event.getUTCMonth() + 1,
      precision: "month_day",
    },
  );
  assert(created.status === 201, `birthday saved: ${created.status}`);
  // A hundred more people with the same birthday, each with its own
  // scheduled day-of notices, as a large workspace holds.
  const copies = Array.from({ length: 100 }, () => ({
    date: crypto.randomUUID(),
    person: crypto.randomUUID(),
    reminder: crypto.randomUUID(),
  }));
  const people = copies.map((copy) => copy.person);
  const dates = copies.map((copy) => copy.date);
  const reminders = copies.map((copy) => copy.reminder);
  await sql`
    insert into crm.people (id, workspace_id, given_name)
    select id, ${fixture.workspaceId}::uuid, 'Copy'
    from unnest(${people}::uuid[]) as id
  `;
  await sql`
    insert into crm.person_dates (id, person_id, kind, month, day, precision, workspace_id)
    select copy.date_id, copy.person_id, source.kind, source.month,
      source.day, source.precision,
        (select scope.workspace_id from crm.people scope where scope.id = copy.person_id)
    from unnest(${dates}::uuid[], ${people}::uuid[])
      as copy(date_id, person_id)
    cross join crm.person_dates source
    where source.person_id = ${personId}::uuid
  `;
  await sql`
    insert into crm.reminders (
      id, workspace_id, person_id, person_date_id, target_kind, title,
      anchor_on, recurrence_unit, recurrence_interval, send_time, is_active
    )
    select copy.reminder_id, source.workspace_id, copy.person_id,
      copy.date_id, source.target_kind, source.title, source.anchor_on,
      source.recurrence_unit, source.recurrence_interval, source.send_time,
      true
    from unnest(${reminders}::uuid[], ${people}::uuid[], ${dates}::uuid[])
      as copy(reminder_id, person_id, date_id)
    cross join crm.reminders source
    where source.person_id = ${personId}::uuid
  `;
  await sql`
    insert into crm.reminder_occurrences (
      reminder_id, member_id, occurs_on, deliver_at, channel, status,
      title_snapshot, created_at, updated_at
    , workspace_id)
    select copy.reminder_id, source.member_id, source.occurs_on,
      source.deliver_at, source.channel, 'pending', source.title_snapshot,
      now(), now(),
        (select scope.workspace_id from crm.reminders scope where scope.id = copy.reminder_id)
    from unnest(${reminders}::uuid[]) as copy(reminder_id)
    cross join crm.reminder_occurrences source
    join crm.reminders reminder on reminder.id = source.reminder_id
    where reminder.person_id = ${personId}::uuid
  `;
  // Every window holds its eight dates before the rule exists.
  await deliveryRepository.replenish({ now: new Date() });
  await sql`
    insert into crm.reminder_rules (workspace_id, days_before, is_active)
    values (${fixture.workspaceId}::uuid, 7, true)
  `;
  const statements = new Map<string, string>();
  const inserted: number[] = [];
  const counted = deliveryConnection.db.withPlugin({
    transformQuery: (args) => {
      const node = args.node as { readonly sqlFragments?: readonly string[] };
      statements.set(args.queryId.queryId, node.sqlFragments?.join("?") ?? "");
      return args.node;
    },
    transformResult: (args) => {
      const text = statements.get(args.queryId.queryId) ?? "";
      if (/^\s*insert into crm\.reminder_occurrences/.test(text)) {
        inserted.push(Number(args.result.numAffectedRows ?? 0));
      }
      return Promise.resolve(args.result);
    },
  });
  // A rule change refreshes the notices inside its own workspace's scope.
  await writeWithinWorkspace(
    counted,
    fixture.workspaceId,
    (transaction) =>
      refreshLeadNotices({ opaque: transaction }, fixture.workspaceId),
  );
  const total = inserted.reduce((sum, rows) => sum + rows, 0);
  assert(
    total >= 101 * 8 && inserted.length > 1 &&
      inserted.every((rows) => rows <= TOP_UP_CHUNK_ROWS),
    `every advance notice arrives in chunks of at most ${TOP_UP_CHUNK_ROWS}: ${
      JSON.stringify(inserted)
    }`,
  );
});

Deno.test("[AUD-W1] a restored person's recurring reminder has its next date at once", async () => {
  const fixture = await register(
    `restore-window-${crypto.randomUUID()}@example.test`,
    "Restore window",
  );
  const personId = await createPerson(fixture, "Restored person");
  const created = await request(fixture, "/api/v1/reminders", "POST", {
    anchorOn: futureReminderAnchor(),
    personId,
    recurrenceInterval: 1,
    recurrenceUnit: "day",
    requestId: crypto.randomUUID(),
    sendTime: "09:00",
    title: "Daily while away",
  });
  assert(created.status === 201, `daily reminder created: ${created.status}`);
  const reminderId = (await created.json() as CreatedReminder).reminder.id;
  const transition = async (action: "archive" | "restore") => {
    const read = await request(fixture, `/api/v1/people/${personId}`);
    const { person } = await read.json() as {
      readonly person: { readonly updatedAt: string };
    };
    const response = await request(
      fixture,
      `/api/v1/people/${personId}/${action}`,
      "POST",
      { expectedUpdatedAt: person.updatedAt },
    );
    assert(response.status === 200, `${action}: ${response.status}`);
  };
  await transition("archive");
  // A long archive: every date the window held has passed, delivered, so
  // nothing is left due for a later suite's worker to claim.
  await sql`
    update crm.reminder_occurrences set occurs_on = occurs_on - 30,
      deliver_at = deliver_at - interval '30 days', status = 'sent',
      sent_at = now(), attempt_count = 1, provider_result_state = 'confirmed',
      provider_receipt = 'in-app', provider_effect_at = now(),
      visible_at = now()
    where reminder_id = ${reminderId}::uuid
  `;
  await transition("restore");
  // No worker runs between the restore and this read.
  const [ahead] = await sql<{ readonly count: number }[]>`
    select count(*)::int as count from crm.reminder_occurrences
    where reminder_id = ${reminderId}::uuid and status = 'pending'
      and deliver_at > now()
  `;
  assert(
    ahead!.count === 8,
    `the restore refills the window at once: ${ahead!.count} dates ahead`,
  );
});

Deno.test("[MCP-E2] a restore and a time-zone save in one workspace take the workspace row in one order", async () => {
  const fixture = await register(
    `restore-zone-${crypto.randomUUID()}@example.test`,
    "Restore against a zone change",
  );
  const personId = await createPerson(fixture, "Restored while moving");
  const created = await request(fixture, "/api/v1/reminders", "POST", {
    anchorOn: futureReminderAnchor(),
    personId,
    recurrenceInterval: 1,
    recurrenceUnit: "day",
    requestId: crypto.randomUUID(),
    sendTime: "09:00",
    title: "Daily across a move",
  });
  assert(created.status === 201, `daily reminder created: ${created.status}`);
  const reminderId = (await created.json() as CreatedReminder).reminder.id;
  const personRevision = async () => {
    const read = await request(fixture, `/api/v1/people/${personId}`);
    const { person } = await read.json() as {
      readonly person: { readonly updatedAt: string };
    };
    return person.updatedAt;
  };
  const archived = await request(
    fixture,
    `/api/v1/people/${personId}/archive`,
    "POST",
    { expectedUpdatedAt: await personRevision() },
  );
  assert(archived.status === 200, `archive: ${archived.status}`);
  // Every date the window held has passed, delivered, so the restore has a
  // whole window to refill and nothing is left due for a worker to claim.
  await sql`
    update crm.reminder_occurrences set occurs_on = occurs_on - 30,
      deliver_at = deliver_at - interval '30 days', status = 'sent',
      sent_at = now(), attempt_count = 1, provider_result_state = 'confirmed',
      provider_receipt = 'in-app', provider_effect_at = now(),
      visible_at = now()
    where reminder_id = ${reminderId}::uuid
  `;
  const expectedUpdatedAt = await personRevision();
  const zone = "Pacific/Kiritimati";
  const deadlocks = async () =>
    (await sql<{ readonly count: number }[]>`
      select deadlocks::int as count from pg_stat_database
      where datname = current_database()
    `)[0]!.count;
  const deadlocksBefore = await deadlocks();
  // A third session holds the workspace's settings, so the restore stops at
  // its refill with the workspace row already held, and the preference save
  // is started only once the restore is provably waiting there.
  const holder = openSql(databaseUrl, { max: 1 });
  let release!: () => void;
  const released = new Promise<void>((resolve) => release = resolve);
  let holding!: (pid: number) => void;
  const held = new Promise<number>((resolve) => holding = resolve);
  const holderDone = holder.begin(async (transaction) => {
    const [backend] = await transaction<{ readonly pid: number }[]>`
      select pg_backend_pid() as pid
    `;
    await transaction`
      select workspace_id from crm.workspace_settings
      where workspace_id = ${fixture.workspaceId}::uuid
      for update
    `;
    holding(backend!.pid);
    await released;
  });
  const requests: Promise<Response>[] = [];
  try {
    // A holder that fails before it holds the row fails the test here.
    const holderPid = await Promise.race([
      held,
      holderDone.then((): never => {
        throw new Error("the holding session ended before it held the row");
      }),
    ]);
    const restoring = request(
      fixture,
      `/api/v1/people/${personId}/restore`,
      "POST",
      { expectedUpdatedAt },
    );
    requests.push(restoring);
    const restorePid = await waitingBehind(sql, holderPid);
    const saving = request(fixture, "/api/v1/settings/preferences", "PUT", {
      contactNameOrder: "given_family_nickname",
      contactSortOrder: "given_name_asc",
      fluidLayout: false,
      locale: "en",
      measurementSystem: "metric",
      temperatureScale: "celsius",
      timezone: zone,
    });
    requests.push(saving);
    await waitingBehind(sql, restorePid, [holderPid]);
    release();
    await holderDone;
    const [restored, saved] = await Promise.all([restoring, saving]);
    const bodies = [await restored.text(), await saved.text()];
    assert(
      restored.status === 200 && saved.status === 200,
      `both commit: restore ${restored.status}, save ${saved.status}, ${
        await deadlocks() - deadlocksBefore
      } deadlock(s) detected ${JSON.stringify(bodies)}`,
    );
  } finally {
    release();
    await holderDone.catch(() => undefined);
    // Both requests settle before the test ends, so a wait that failed above
    // reports itself rather than a request left running.
    for (const settled of await Promise.allSettled(requests)) {
      if (settled.status === "fulfilled" && !settled.value.bodyUsed) {
        await settled.value.body?.cancel();
      }
    }
    await holder.end();
  }
  const [window] = await sql<{
    readonly elsewhere: number;
    readonly inZone: number;
  }[]>`
    select
      count(*) filter (where deliver_at =
        (occurs_on + time '09:00') at time zone ${zone})::int as "inZone",
      count(*) filter (where deliver_at <>
        (occurs_on + time '09:00') at time zone ${zone})::int as elsewhere
    from crm.reminder_occurrences
    where reminder_id = ${reminderId}::uuid
      and member_id = ${fixture.memberId}::uuid and status = 'pending'
  `;
  assert(
    window!.inZone === 8 && window!.elsewhere === 0,
    `the refilled window is in the new zone: ${JSON.stringify(window)}`,
  );
});

for (
  const [save, slug] of [
    ["that keeps its slug", undefined],
    ["that changes its slug", `top-up-${crypto.randomUUID().slice(0, 8)}`],
  ] as const
) {
  Deno.test(`[MCP-F2] a workspace settings save ${save} and the worker's top-up take the member row in one order`, async () => {
    const fixture = await register(
      `settings-top-up-${crypto.randomUUID()}@example.test`,
      "Settings against a top-up",
    );
    const personId = await createPerson(fixture, "Topped up while moving");
    const created = await request(fixture, "/api/v1/reminders", "POST", {
      anchorOn: futureReminderAnchor(),
      personId,
      recurrenceInterval: 1,
      recurrenceUnit: "day",
      requestId: crypto.randomUUID(),
      sendTime: "09:00",
      title: "Daily across a workspace move",
    });
    assert(created.status === 201, `daily reminder created: ${created.status}`);
    const reminderId = (await created.json() as CreatedReminder).reminder.id;
    // Every date the window held has passed, delivered, so the worker's
    // top-up has a whole window to mint for the owner.
    await sql`
      update crm.reminder_occurrences set occurs_on = occurs_on - 30,
        deliver_at = deliver_at - interval '30 days', status = 'sent',
        sent_at = now(), attempt_count = 1, provider_result_state = 'confirmed',
        provider_receipt = 'in-app', provider_effect_at = now(),
        visible_at = now()
      where reminder_id = ${reminderId}::uuid
    `;
    const zone = "Pacific/Kiritimati";
    const deadlocks = async () =>
      (await sql<{ readonly count: number }[]>`
        select deadlocks::int as count from pg_stat_database
        where datname = current_database()
      `)[0]!.count;
    const deadlocksBefore = await deadlocks();
    // A third session holds the owner's preferences, so the top-up stops
    // with the workspace's settings already held, and the save is started
    // only once the top-up is provably waiting there.
    const holder = openSql(databaseUrl, { max: 1 });
    let release!: () => void;
    const released = new Promise<void>((resolve) => release = resolve);
    let holding!: (pid: number) => void;
    const held = new Promise<number>((resolve) => holding = resolve);
    const holderDone = holder.begin(async (transaction) => {
      const [backend] = await transaction<{ readonly pid: number }[]>`
        select pg_backend_pid() as pid
      `;
      await transaction`
        select member_id from crm.member_preferences
        where member_id = ${fixture.memberId}::uuid
        for update
      `;
      holding(backend!.pid);
      await released;
    });
    const pending: Promise<unknown>[] = [];
    try {
      const holderPid = await Promise.race([
        held,
        holderDone.then((): never => {
          throw new Error("the holding session ended before it held the row");
        }),
      ]);
      const toppingUp = deliveryRepository.replenish({ now: new Date() });
      pending.push(toppingUp);
      const topUpPid = await waitingBehind(sql, holderPid);
      const saving = request(fixture, "/api/v1/settings/workspace", "PUT", {
        defaultLocale: "en",
        defaultReminderTime: "09:00",
        defaultTimezone: zone,
        name: "Moved while topping up",
        ...(slug ? { slug } : {}),
      });
      pending.push(saving);
      await waitingBehind(sql, topUpPid, [holderPid]);
      release();
      await holderDone;
      const [toppedUp, saved] = await Promise.allSettled([toppingUp, saving]);
      const answer = saved.status === "fulfilled"
        ? `${saved.value.status} ${await saved.value.text()}`
        : String(saved.reason);
      assert(
        toppedUp.status === "fulfilled" && saved.status === "fulfilled" &&
          saved.value.status === 200,
        `both commit: top-up ${
          toppedUp.status === "fulfilled" ? "ok" : String(toppedUp.reason)
        }, save ${answer}, ${
          await deadlocks() - deadlocksBefore
        } deadlock(s) detected`,
      );
    } finally {
      release();
      await holderDone.catch(() => undefined);
      // Both settle before the test ends, so a wait that failed above
      // reports itself rather than a request left running.
      for (const settled of await Promise.allSettled(pending)) {
        if (
          settled.status === "fulfilled" && settled.value instanceof Response &&
          !settled.value.bodyUsed
        ) {
          await settled.value.body?.cancel();
        }
      }
      await holder.end();
    }
    assert(
      await deadlocks() === deadlocksBefore,
      "no deadlock was detected",
    );
    const [workspace] = await sql<{ readonly slug: string | null }[]>`
      select slug from crm.workspaces where id = ${fixture.workspaceId}::uuid
    `;
    assert(
      workspace!.slug === (slug ?? null),
      `the saved slug: ${workspace!.slug}`,
    );
    // The save waited for the top-up, then moved what it minted.
    const [window] = await sql<{
      readonly elsewhere: number;
      readonly inZone: number;
    }[]>`
      select
        count(*) filter (where deliver_at =
          (occurs_on + time '09:00') at time zone ${zone})::int as "inZone",
        count(*) filter (where deliver_at <>
          (occurs_on + time '09:00') at time zone ${zone})::int as elsewhere
      from crm.reminder_occurrences
      where reminder_id = ${reminderId}::uuid
        and member_id = ${fixture.memberId}::uuid and status = 'pending'
    `;
    assert(
      window!.inZone === 8 && window!.elsewhere === 0,
      `the minted window is in the new zone: ${JSON.stringify(window)}`,
    );
  });
}

/** How many of a member's pending dates of a reminder fall at 09:00 in `zone`. */
async function pendingIn(
  reminderId: string,
  memberId: string,
  zone: string,
): Promise<{ readonly elsewhere: number; readonly inZone: number }> {
  const [window] = await sql<{
    readonly elsewhere: number;
    readonly inZone: number;
  }[]>`
    select
      count(*) filter (where deliver_at =
        (occurs_on + time '09:00') at time zone ${zone})::int as "inZone",
      count(*) filter (where deliver_at <>
        (occurs_on + time '09:00') at time zone ${zone})::int as elsewhere
    from crm.reminder_occurrences
    where reminder_id = ${reminderId}::uuid
      and member_id = ${memberId}::uuid and status = 'pending'
  `;
  return window!;
}

/** A daily reminder at 09:00 whose generated dates have all been delivered. */
async function deliveredDailyReminder(fixture: Fixture): Promise<string> {
  const personId = await createPerson(fixture, "Reminded daily");
  const created = await request(fixture, "/api/v1/reminders", "POST", {
    anchorOn: futureReminderAnchor(),
    personId,
    recurrenceInterval: 1,
    recurrenceUnit: "day",
    requestId: crypto.randomUUID(),
    sendTime: "09:00",
    title: "Daily",
  });
  assert(created.status === 201, `daily reminder created: ${created.status}`);
  const reminderId = (await created.json() as CreatedReminder).reminder.id;
  await sql`
    update crm.reminder_occurrences set occurs_on = occurs_on - 30,
      deliver_at = deliver_at - interval '30 days', status = 'sent',
      sent_at = now(), attempt_count = 1, provider_result_state = 'confirmed',
      provider_receipt = 'in-app', provider_effect_at = now(),
      visible_at = now()
    where reminder_id = ${reminderId}::uuid
  `;
  return reminderId;
}

/** A settled call's answer, or why it failed, for an assertion message. */
async function outcome(
  settled: PromiseSettledResult<Response | void>,
): Promise<string> {
  if (settled.status === "rejected") return String(settled.reason);
  return settled.value
    ? `${settled.value.status} ${await settled.value.text()}`
    : "ok";
}

Deno.test("[MCP-F4] a member change, a workspace settings save, and the worker's top-up take the member rows in one order", async () => {
  const suffix = crypto.randomUUID();
  const fixture = await register(
    `ring-owner-${suffix}@example.test`,
    "Ring circle",
  );
  const adminEmail = `ring-admin-${suffix}@example.test`;
  const adminHome = await register(adminEmail, "Ring admin home");
  const adminMemberId = await addMembership(
    sql,
    adminHome.userId,
    fixture.workspaceId,
    "admin",
  );
  const admin = await signInTo(adminEmail, fixture.workspaceId);
  // The owner's window has passed, so the top-up mints a whole one for them.
  const reminderId = await deliveredDailyReminder(fixture);
  const zone = "Pacific/Kiritimati";
  // A third session holds the owner's preferences, so the top-up stops with
  // the workspace's settings already held `for share`.
  const holder = await holdRows(databaseUrl, (transaction) =>
    transaction`
      select member_id from crm.member_preferences
      where member_id = ${fixture.memberId}::uuid
      for update
    `);
  const pending: Promise<Response | void>[] = [];
  try {
    const toppingUp = deliveryRepository.replenish({ now: new Date() });
    pending.push(toppingUp);
    const topUpPid = await waitingBehind(sql, holder.pid);
    // The admin's save holds the admin's member row and waits for the
    // settings row the top-up holds.
    const saving = request(admin, "/api/v1/settings/workspace", "PUT", {
      defaultLocale: "en",
      defaultReminderTime: "09:00",
      defaultTimezone: zone,
      name: "Ring circle",
    });
    pending.push(saving);
    const savePid = await waitingBehind(sql, topUpPid, [holder.pid]);
    // The owner's change of the admin holds the owner's member row and waits
    // for the admin's, which the save holds; the top-up then mints for the
    // owner, and its foreign key needs the owner's member row.
    const changing = request(
      fixture,
      `/api/v1/settings/members/${adminMemberId}`,
      "PATCH",
      { role: "member", status: "active" },
    );
    pending.push(changing);
    await waitingBehind(sql, savePid, [holder.pid, topUpPid]);
    await holder.release();
    const [toppedUp, saved, changed] = await Promise.allSettled([
      toppingUp,
      saving,
      changing,
    ]);
    assert(
      toppedUp.status === "fulfilled" && saved.status === "fulfilled" &&
        saved.value.status === 200 && changed.status === "fulfilled" &&
        changed.value.status === 200,
      `all three commit: top-up ${await outcome(
        toppedUp,
      )}, save ${await outcome(
        saved,
      )}, change ${await outcome(changed)}`,
    );
  } finally {
    await holder.release();
    // Every call settles before the test ends, so a wait that failed above
    // reports itself rather than a request left running.
    for (const settled of await Promise.allSettled(pending)) {
      if (
        settled.status === "fulfilled" && settled.value instanceof Response &&
        !settled.value.bodyUsed
      ) {
        await settled.value.body?.cancel();
      }
    }
  }
  const [member] = await sql<{ readonly role: string }[]>`
    select role from crm.workspace_members where id = ${adminMemberId}::uuid
  `;
  assert(member?.role === "member", `the admin was demoted: ${member?.role}`);
  // The save waited for the top-up, then moved what it minted.
  const window = await pendingIn(reminderId, fixture.memberId, zone);
  assert(
    window.inZone === 8 && window.elsewhere === 0,
    `the minted window is in the new zone: ${JSON.stringify(window)}`,
  );
});

Deno.test("[MCP-F4] a workspace settings save reschedules against the zone it replaces, read under its lock", async () => {
  const fixture = await register(
    `stale-zone-${crypto.randomUUID()}@example.test`,
    "Stale zone circle",
  );
  const reminderId = await deliveredDailyReminder(fixture);
  const save = (defaultTimezone: string) =>
    request(fixture, "/api/v1/settings/workspace", "PUT", {
      defaultLocale: "en",
      defaultReminderTime: "09:00",
      defaultTimezone,
      name: "Stale zone circle",
    });
  const home = "America/New_York";
  const away = "Pacific/Kiritimati";
  const first = await save(home);
  assert(first.status === 200, `the first zone saves: ${first.status}`);
  await first.body?.cancel();
  await deliveryRepository.replenish({ now: new Date() });
  const before = await pendingIn(reminderId, fixture.memberId, home);
  assert(
    before.inZone > 0 && before.elsewhere === 0,
    `the window starts in the first zone: ${JSON.stringify(before)}`,
  );
  // A third session holds the settings row, so the save that moves away stops
  // after its first read, and the save that moves back reads the zone before
  // the first commits and then waits for it.
  const holder = await holdRows(databaseUrl, (transaction) =>
    transaction`
      select workspace_id from crm.workspace_settings
      where workspace_id = ${fixture.workspaceId}::uuid
      for update
    `);
  const pending: Promise<Response>[] = [];
  try {
    const movingAway = save(away);
    pending.push(movingAway);
    const awayPid = await waitingBehind(sql, holder.pid);
    const movingBack = save(home);
    pending.push(movingBack);
    await waitingBehind(sql, awayPid, [holder.pid]);
    await holder.release();
    const [moved, back] = await Promise.all([movingAway, movingBack]);
    const answers = [await moved.text(), await back.text()];
    assert(
      moved.status === 200 && back.status === 200,
      `both saves commit: ${moved.status} ${back.status} ${
        JSON.stringify(answers)
      }`,
    );
  } finally {
    await holder.release();
    for (const result of await Promise.allSettled(pending)) {
      if (result.status === "fulfilled" && !result.value.bodyUsed) {
        await result.value.body?.cancel();
      }
    }
  }
  const [setting] = await sql<{ readonly zone: string | null }[]>`
    select default_timezone as zone from crm.workspace_settings
    where workspace_id = ${fixture.workspaceId}::uuid
  `;
  assert(setting?.zone === home, `the last save wins: ${setting?.zone}`);
  const after = await pendingIn(reminderId, fixture.memberId, home);
  assert(
    after.inZone === before.inZone && after.elsewhere === 0,
    `the window is back in the zone the setting names: ${
      JSON.stringify(after)
    }`,
  );
});

Deno.test("[AUD-W3] a person's reminders answer 404 for an unknown or foreign person", async () => {
  const suffix = crypto.randomUUID();
  const fixture = await register(
    `reminder-person-${suffix}@example.test`,
    "Reminder person check",
  );
  const foreign = await register(
    `reminder-person-foreign-${suffix}@example.test`,
    "Reminder person check foreign",
  );
  const foreignPersonId = await createPerson(
    foreign,
    "Foreign reminder person",
  );
  await createReminder(foreign, foreignPersonId, "Foreign reminder");
  for (const subject of [crypto.randomUUID(), foreignPersonId]) {
    const answered = await request(
      fixture,
      `/api/v1/people/${subject}/reminders`,
    );
    const problem = await answered.json() as { readonly code?: string };
    assert(
      answered.status === 404 && problem.code === "person_not_found",
      `reminders for a person outside the workspace answered ${answered.status} ${
        JSON.stringify(problem)
      }`,
    );
  }
  const personId = await createPerson(fixture, "Known reminder person");
  const known = await request(fixture, `/api/v1/people/${personId}/reminders`);
  assert(
    known.status === 200,
    `a known person's reminders answered ${known.status}`,
  );
});

Deno.test({
  name: "PLANNING-001 PostgreSQL reminders resources close",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await closeResources();
  },
});
