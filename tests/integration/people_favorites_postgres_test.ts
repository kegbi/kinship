/**
 * Starred people, the tag facet, the directory's orders, and what a listed
 * person says beside their name, against PostgreSQL (GAP-053, PEOPLE-010).
 *
 * The star is `people.is_starred`, one flag the workspace shares. These
 * suites prove it is written only through the people use case, audited once
 * per change, refused for an archived person and outside the workspace, and
 * never moves the person's revision; that the tag facet counts the people of
 * the view shown and nothing else; that every order, with and without
 * starred people first, pages by cursor to exactly the list read whole; and
 * that what comes up next and who is due for contact follow the member's day.
 */

import {
  CapturedVerificationMail,
  createConfiguredApiApp,
} from "../../apps/api/composition.ts";
import { browserSecurityPolicy } from "../../apps/api/security_config.ts";
import { assert, assertEquals } from "../../packages/backend/testing/assert.ts";
import {
  openSql,
  requireDatabaseUrl,
  revokeMembership,
} from "../support/database.ts";
import { apiSupport, ORIGIN, type SignedInFixture } from "../support/api.ts";
import {
  createPersonStarManagement,
  personStarAuditFrom,
} from "../../packages/backend/modules/people/public.ts";
import { PostgresPersonStarRepository } from "../../packages/backend/modules/people/adapters/postgres/person_star_repository.ts";
import { PostgresAuditEventRecorder } from "../../packages/backend/modules/governance/adapters/postgres/audit_event_recorder.ts";
import { peopleTransactionRunner } from "../../packages/backend/modules/people/composition.ts";
import { workspaceActors } from "../../packages/backend/modules/workspaces/composition.ts";
import { connectDatabase } from "../../packages/backend/platform/postgres/database.ts";
import { PostgresPeopleDirectoryRepository } from "../../packages/backend/read-models/people-directory/adapters/postgres/people_directory_repository.ts";
import {
  createPeopleDirectory,
  type ListPeopleInput,
} from "../../packages/backend/read-models/people-directory/public.ts";
import { canonicalJson } from "../../packages/backend/modules/import-export/domain/formats/canonical.ts";
import { fixedClock } from "../../packages/backend/testing/fakes.ts";
import { createPerson } from "../support/fixtures.ts";

const databaseUrl = requireDatabaseUrl();
const sql = openSql(databaseUrl);
const mail = new CapturedVerificationMail();
const configured = createConfiguredApiApp(
  databaseUrl,
  mail,
  browserSecurityPolicy("test", ORIGIN),
);
const api = apiSupport(configured.app, mail, sql);

interface DirectoryPage {
  readonly nextCursor?: string;
  readonly people: readonly {
    readonly givenName: string;
    readonly id: string;
    readonly isStarred: boolean;
  }[];
}

function register(label: string): Promise<SignedInFixture> {
  return api.register(
    `stars-${label}-${crypto.randomUUID()}@example.test`,
    `Stars ${label}`,
  );
}

function person(owner: SignedInFixture, givenName: string): Promise<string> {
  return createPerson(api, owner, {
    duplicateOverride: true,
    familyName: "Tester",
    givenName,
    isPartial: false,
  });
}

async function audits(personId: string, action: string): Promise<number> {
  const [row] = await sql<{ readonly count: number }[]>`
    select count(*)::int as count from crm.audit_events
    where person_id = ${personId} and action = ${action}
  `;
  return row?.count ?? 0;
}

async function starState(personId: string) {
  const [row] = await sql<
    { readonly is_starred: boolean; readonly updated_at: string }[]
  >`
    select is_starred, updated_at::text from crm.people where id = ${personId}
  `;
  return row!;
}

async function directory(
  owner: SignedInFixture,
  query: string,
): Promise<DirectoryPage> {
  const response = await api.request(owner, `/api/v1/people?${query}`);
  assertEquals(response.status, 200, await response.clone().text());
  return await response.json() as DirectoryPage;
}

/** Every page of `query`, two people at a time. */
async function paged(
  owner: SignedInFixture,
  query: string,
): Promise<readonly string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const answer = await directory(
      owner,
      `${query}&limit=2${
        cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""
      }`,
    );
    ids.push(...answer.people.map((row) => row.id));
    cursor = answer.nextCursor;
    if (!cursor) return ids;
  }
  throw new Error("the directory never stopped paging");
}

Deno.test("[PEOPLE-010] starring goes through people, is audited once, and keeps the revision", async () => {
  const owner = await register("write");
  const ada = await person(owner, "Ada");
  const before = await starState(ada);

  const starred = await api.request(owner, `/api/v1/people/${ada}/star`, "PUT");
  assertEquals(starred.status, 200, await starred.clone().text());
  assertEquals(await starred.json(), { isStarred: true, status: "ready" });
  const after = await starState(ada);
  assertEquals(after.is_starred, true);
  assertEquals(after.updated_at, before.updated_at, "the revision stays");
  assertEquals(await audits(ada, "people.person-starred"), 1);

  const again = await api.request(owner, `/api/v1/people/${ada}/star`, "PUT");
  assertEquals(again.status, 200);
  assertEquals(
    await audits(ada, "people.person-starred"),
    1,
    "a repeated star audits nothing",
  );

  const listed = await directory(owner, "sort=given-name");
  assertEquals(listed.people.find((row) => row.id === ada)?.isStarred, true);

  const unstarred = await api.request(
    owner,
    `/api/v1/people/${ada}/star`,
    "DELETE",
  );
  assertEquals(unstarred.status, 200);
  assertEquals(await unstarred.json(), { isStarred: false, status: "ready" });
  assertEquals((await starState(ada)).is_starred, false);
  assertEquals(await audits(ada, "people.person-unstarred"), 1);
});

Deno.test("[PEOPLE-010] an archived person's star, another workspace's person, and a revoked member are refused", async () => {
  const owner = await register("refusals");
  const foreign = await register("foreign");
  const ada = await person(owner, "Ada");
  const grace = await person(owner, "Grace");
  const outsider = await person(foreign, "Outsider");
  await api.request(owner, `/api/v1/people/${grace}/star`, "PUT");
  await sql`update crm.people set archived_at = now() where id in (${ada}, ${grace})`;

  const archived = await api.request(
    owner,
    `/api/v1/people/${ada}/star`,
    "PUT",
  );
  assertEquals(archived.status, 409);
  assertEquals((await archived.json()).code, "archived_write_rejected");
  const archivedUnstar = await api.request(
    owner,
    `/api/v1/people/${grace}/star`,
    "DELETE",
  );
  assertEquals(archivedUnstar.status, 409);
  assertEquals(
    (await starState(grace)).is_starred,
    true,
    "an archived person keeps the star they had",
  );
  assertEquals((await starState(ada)).is_starred, false);

  const crossWorkspace = await api.request(
    owner,
    `/api/v1/people/${outsider}/star`,
    "PUT",
  );
  assertEquals(crossWorkspace.status, 404);
  assertEquals((await starState(outsider)).is_starred, false);

  const connection = connectDatabase(databaseUrl);
  try {
    const stars = createPersonStarManagement({
      actors: workspaceActors(),
      audit: personStarAuditFrom(new PostgresAuditEventRecorder()),
      clock: { now: () => new Date() },
      repository: new PostgresPersonStarRepository(),
      transaction: peopleTransactionRunner(connection.db),
    });
    const active = await person(owner, "Mary");
    await revokeMembership(sql, owner.memberId);
    assertEquals(
      await stars.set(owner, active, true),
      { status: "forbidden" },
    );
    assertEquals((await starState(active)).is_starred, false);
  } finally {
    await connection.destroy();
  }
});

Deno.test("[PEOPLE-010] the tag facet counts the view's people and nothing else", async () => {
  const owner = await register("facet");
  const foreign = await register("facet-foreign");
  const people = await Promise.all(
    ["Ada", "Grace", "Alan", "Mary"].map((name) => person(owner, name)),
  );
  const tags = new Map<string, string>();
  for (const name of ["Friends", "Family", "Work"]) {
    const [row] = await sql<{ readonly id: string }[]>`
      insert into crm.tags (workspace_id, name, slug)
      values (${owner.workspaceId}, ${name}, ${name.toLowerCase()})
      returning id::text
    `;
    tags.set(name, row!.id);
  }
  const link = async (personId: string, tag: string) =>
    await sql`
      insert into crm.person_tags (person_id, tag_id, workspace_id)
      values (${personId}, ${tags.get(
      tag,
    )!}, (select scope.workspace_id from crm.people scope where scope.id = ${personId}::uuid))
    `;
  const [ada, grace, alan, mary] = people as [string, string, string, string];
  await link(ada, "Friends");
  await link(grace, "Friends");
  await link(alan, "Friends");
  await link(ada, "Family");
  await link(mary, "Work");
  await sql`update crm.people set archived_at = now() where id = ${mary}`;
  await sql`update crm.people set deleted_at = now() where id = ${alan}`;
  const outsider = await person(foreign, "Outsider");
  const [foreignTag] = await sql<{ readonly id: string }[]>`
    insert into crm.tags (workspace_id, name, slug)
    values (${foreign.workspaceId}, 'Friends', 'friends') returning id::text
  `;
  await sql`
    insert into crm.person_tags (person_id, tag_id, workspace_id)
    values (${outsider}, ${
    foreignTag!.id
  }, (select scope.workspace_id from crm.people scope where scope.id = ${outsider}::uuid))
  `;

  const facet = async (lifecycle: string) => {
    const response = await api.request(
      owner,
      `/api/v1/people/tag-facet?lifecycle=${lifecycle}`,
    );
    assertEquals(response.status, 200, await response.clone().text());
    return await response.json();
  };
  assertEquals(await facet("active"), {
    lifecycle: "active",
    status: "ready",
    tags: [
      { count: 2, id: tags.get("Friends"), name: "Friends" },
      { count: 1, id: tags.get("Family"), name: "Family" },
    ],
    truncated: false,
  });
  assertEquals(await facet("archived"), {
    lifecycle: "archived",
    status: "ready",
    tags: [{ count: 1, id: tags.get("Work"), name: "Work" }],
    truncated: false,
  });

  for (let index = 0; index < 30; index++) {
    const [row] = await sql<{ readonly id: string }[]>`
      insert into crm.tags (workspace_id, name, slug)
      values (${owner.workspaceId}, ${`Extra ${index}`}, ${`extra-${index}`})
      returning id::text
    `;
    await sql`insert into crm.person_tags (person_id, tag_id, workspace_id) values (${grace}, ${
      row!.id
    }, (select scope.workspace_id from crm.people scope where scope.id = ${grace}::uuid))`;
  }
  const bounded = await facet("active");
  assertEquals(bounded.tags.length, 30);
  assertEquals(bounded.truncated, true);
  assertEquals(bounded.tags[0].name, "Friends", "most carried first");
});

Deno.test("[PEOPLE-010] every order pages by cursor to exactly the whole list", async () => {
  const owner = await register("orders");
  const names = ["Zed", "Amy", "Bob", "Cy", "Dee", "Eve", "Flo"];
  const ids = new Map<string, string>();
  for (const name of names) ids.set(name, await person(owner, name));
  const id = (name: string) => ids.get(name)!;
  // Calls, conversations, and activities: Bob most recently, then Dee, Cy, and
  // Amy. Eve's conversation is older, but its newest message is newer. A note
  // is no contact, so Flo, who only has one from today, was never in touch.
  const call = async (name: string, at: string) =>
    await sql`
      insert into crm.calls (workspace_id, person_id, called_at)
      values (${owner.workspaceId}, ${id(name)}, ${at}::timestamptz)
    `;
  await call("Amy", "2026-09-01T10:00:00Z");
  await call("Bob", "2026-09-20T10:00:00Z");
  await call("Cy", "2026-09-10T10:00:00Z");
  await call("Cy", "2026-09-02T10:00:00Z");
  const [thread] = await sql<{ readonly id: string }[]>`
    insert into crm.conversation_threads (workspace_id, person_id, happened_at)
    values (${owner.workspaceId}, ${id("Eve")}, '2026-08-01T10:00:00Z')
    returning id::text
  `;
  await sql`
    insert into crm.messages (conversation_id, content, written_at, direction, workspace_id)
    values (${
    thread!.id
  }, 'Hello', '2026-09-15T10:00:00Z', 'inbound', (select scope.workspace_id from crm.conversation_threads scope where scope.id = ${
    thread!.id
  }::uuid))
  `;
  const [activity] = await sql<{ readonly id: string }[]>`
    insert into crm.activities (workspace_id, summary, happened_at)
    values (${owner.workspaceId}, 'A walk', '2026-09-12T10:00:00Z')
    returning id::text
  `;
  await sql`
    insert into crm.activity_participants (activity_id, person_id, workspace_id)
    values (${activity!.id}, ${id("Dee")}, ${owner.workspaceId})
  `;
  await sql`
    insert into crm.notes (workspace_id, person_id, body)
    values (${owner.workspaceId}, ${id("Flo")}, 'Prefers tea')
  `;
  // Updated: Dee most recently, then Flo; the rest at creation.
  await sql`update crm.people set updated_at = now() + interval '2 minutes' where id = ${
    id("Dee")
  }`;
  await sql`update crm.people set updated_at = now() + interval '1 minute' where id = ${
    id("Flo")
  }`;
  for (const name of ["Cy", "Flo"]) {
    const starred = await api.request(
      owner,
      `/api/v1/people/${id(name)}/star`,
      "PUT",
    );
    assertEquals(starred.status, 200);
  }

  const whole = async (query: string) =>
    (await directory(owner, `${query}&limit=50`)).people.map((row) => row.id);
  const named = (list: readonly string[]) =>
    list.map((value) => [...ids].find(([, known]) => known === value)?.[0]);

  assertEquals(
    named(await whole("sort=last-contacted")).slice(0, 5),
    ["Bob", "Eve", "Dee", "Cy", "Amy"],
    "newest contact first: a conversation by its newest message, an activity by when it happened",
  );

  // The person's page says the same: each profile's `lastContactAt` orders the
  // people exactly as the directory does.
  const contacts = await Promise.all(
    [...ids.values()].map(async (personId) => {
      const response = await api.request(owner, `/api/v1/people/${personId}`);
      assertEquals(response.status, 200, await response.clone().text());
      const body = await response.json() as {
        readonly person: { readonly lastContactAt?: string };
      };
      return { at: body.person.lastContactAt, personId };
    }),
  );
  assertEquals(
    ["Eve", "Dee", "Flo"].map((name) =>
      contacts.find((entry) => entry.personId === id(name))?.at
    ),
    ["2026-09-15T10:00:00.000Z", "2026-09-12T10:00:00.000Z", undefined],
    "a newest message and an activity count, a note does not",
  );
  const byProfile = [...contacts].sort((left, right) =>
    left.at === right.at
      ? (left.personId < right.personId ? -1 : 1)
      : left.at === undefined
      ? 1
      : right.at === undefined
      ? -1
      : right.at.localeCompare(left.at)
  ).map((entry) => entry.personId);
  assertEquals(
    await whole("sort=last-contacted"),
    byProfile,
    "the directory's last-contacted order matches every profile's lastContactAt",
  );
  assertEquals(
    named(await whole("sort=recently-updated")).slice(0, 2),
    ["Dee", "Flo"],
  );
  assertEquals(
    named(await whole("sort=given-name&starredFirst=true")).slice(0, 2),
    ["Cy", "Flo"],
    "starred people lead, each group in the order",
  );
  assertEquals(
    named(await whole("sort=given-name&starred=true")),
    ["Cy", "Flo"],
    "the starred filter lists only starred people",
  );

  for (
    const sort of [
      "given-name",
      "family-name",
      "recently-added",
      "last-contacted",
      "recently-updated",
    ]
  ) {
    for (const starredFirst of ["false", "true"]) {
      const query = `sort=${sort}&starredFirst=${starredFirst}`;
      const expected = await whole(query);
      assertEquals(expected.length, names.length, `${query} lists all`);
      assertEquals(await paged(owner, query), expected, `${query} pages`);
    }
  }
  const starredOnly = await paged(owner, "sort=last-contacted&starred=true");
  assertEquals(named(starredOnly), ["Cy", "Flo"]);

  // A cursor for one order is stale for another.
  const first = await directory(owner, "sort=last-contacted&limit=2");
  assert(first.nextCursor, "the first page continues");
  const mismatched = await api.request(
    owner,
    `/api/v1/people?sort=recently-updated&limit=2&cursor=${
      encodeURIComponent(first.nextCursor)
    }`,
  );
  assertEquals(mismatched.status, 409);
  // A page that ended on a person whose last contact then changed is stale.
  const moved = await directory(owner, "sort=last-contacted&limit=1");
  await call("Bob", "2026-09-27T10:00:00Z");
  const changed = await api.request(
    owner,
    `/api/v1/people?sort=last-contacted&limit=1&cursor=${
      encodeURIComponent(moved.nextCursor!)
    }`,
  );
  assertEquals(changed.status, 409, "the anchor's key moved");
});

Deno.test("[PEOPLE-010] the directory, the person's page, and Today give one last contact: an imported one when none is recorded, and never one still ahead", async () => {
  const owner = await register("one-contact");
  const { workspaceId } = owner;
  const [imported, called] = [
    await person(owner, "Ida"),
    await person(owner, "Pia"),
  ];
  // Ida came with a last contact and no history. Pia was called once, which
  // outweighs the later date a cadence kept; the rest about Pia is planned.
  await sql`
    insert into crm.stay_in_touch_cadences (workspace_id, person_id,
      interval_count, next_due_at, last_contacted_at) values
      (${workspaceId}, ${imported}, 30, now() - interval '1 day',
        '2026-09-24T00:00:00Z'),
      (${workspaceId}, ${called}, 30, now() - interval '1 day',
        '2026-12-01T00:00:00Z')
  `;
  await sql`
    insert into crm.calls (workspace_id, person_id, called_at) values
      (${workspaceId}, ${called}, '2026-11-02T10:00:00Z'),
      (${workspaceId}, ${called}, now() + interval '14 days')
  `;
  await sql`
    with thread as (
      insert into crm.conversation_threads (workspace_id, person_id,
        happened_at) values
        (${workspaceId}, ${called}, now() + interval '15 days'),
        (${workspaceId}, ${called}, '2026-10-01T10:00:00Z')
      returning id, happened_at
    )
    insert into crm.messages (workspace_id, conversation_id, content,
      written_at, direction)
    select ${workspaceId}::uuid, thread.id, 'See you then',
      now() + interval '16 days', 'outbound'
    from thread where thread.happened_at < now()
  `;
  await sql`
    with dinner as (
      insert into crm.activities (workspace_id, summary, happened_at)
      values (${workspaceId}, 'Dinner', now() + interval '17 days')
      returning id
    )
    insert into crm.activity_participants (workspace_id, activity_id, person_id)
    select ${workspaceId}::uuid, dinner.id, ${called}::uuid from dinner
  `;

  const read = async (path: string) => {
    const response = await api.request(owner, `/api/v1/${path}`);
    assertEquals(response.status, 200, await response.clone().text());
    return await response.json();
  };
  const [list, today] = [await read("people"), await read("today/attention")];
  const said = async (personId: string) => {
    const row = list.people.find((one: { readonly id: string }) =>
      one.id === personId
    );
    const cadence = today.attention.overdue.find((
      item: { readonly person: { readonly id: string } },
    ) => item.person.id === personId);
    const { person } = await read(`people/${personId}`);
    return [row.lastContactAt, person.lastContactAt, cadence.lastContactedAt]
      .map((at) => at && new Date(at).toISOString());
  };
  assertEquals([await said(imported), await said(called)], [
    Array(3).fill("2026-09-24T00:00:00.000Z"),
    Array(3).fill("2026-11-02T10:00:00.000Z"),
  ]);
});

/**
 * The directory as a member in Tokyo reads it at one in the morning of 22
 * December 2026, while it is still the 21st in UTC.
 */
async function inTokyo(owner: SignedInFixture) {
  await sql`
    update crm.member_preferences set timezone = 'Asia/Tokyo'
    where member_id = ${owner.memberId}
  `;
  const connection = connectDatabase(databaseUrl);
  const directory = createPeopleDirectory({
    actors: workspaceActors(),
    clock: fixedClock("2026-12-21T16:00:00.000Z"),
    repository: new PostgresPeopleDirectoryRepository(connection.db),
    transaction: peopleTransactionRunner(connection.db),
  });
  return {
    close: () => connection.destroy(),
    list: async (input: ListPeopleInput = {}) => {
      const page = await directory.list(owner, input);
      assert(page.status === "ready", `the directory answers ${page.status}`);
      return page;
    },
  };
}

Deno.test("[PEOPLE-010] a listed person says what they do, when they were in contact, and what comes up next", async () => {
  const owner = await register("rows");
  const ids = new Map<string, string>();
  for (const name of ["Ada", "Bob", "Cy", "Dee", "Eve"]) {
    ids.set(name, await person(owner, name));
  }
  const id = (name: string) => ids.get(name)!;
  const { workspaceId } = owner;
  await sql`update crm.people set description = '  Writes letters.  '
    where id = ${id("Ada")}`;
  await sql`update crm.people set description = '   ' where id = ${id("Eve")}`;
  await sql`
    with employer as (
      insert into crm.organizations (workspace_id, name)
      values (${workspaceId}, 'Engine Works') returning id
    )
    insert into crm.person_occupations (
      workspace_id, person_id, organization_id, title, is_current, start_on
    )
    select ${workspaceId}::uuid, held.person_id::uuid,
      case when held.title = 'Analyst' then employer.id end, held.title,
      held.is_current, held.start_on::date
    from employer cross join (values
      (${id("Ada")}, 'Clerk', true, '2019-01-01'),
      (${id("Ada")}, 'Analyst', true, '2024-05-01'),
      (${id("Ada")}, 'Adviser', false, '2026-01-01'),
      (${id("Eve")}, 'Clerk', false, '2020-01-01')
    ) held(person_id, title, is_current, start_on)
  `;
  await sql`insert into crm.calls (workspace_id, person_id, called_at)
    values (${workspaceId}, ${id("Ada")}, '2026-12-01T10:00:00Z')`;
  // Ada's first task is due today in Tokyo, the day of her birthday.
  await sql`
    insert into crm.tasks (workspace_id, person_id, title, status, due_at,
      completed_at) values
      (${workspaceId}, ${id("Ada")}, 'Later', 'open', '2026-12-28T00:00:00Z',
        null),
      (${workspaceId}, ${id("Ada")}, 'Send the draft', 'open',
        '2026-12-21T20:00:00Z', null),
      (${workspaceId}, ${id("Bob")}, 'Whenever', 'open', null, null),
      (${workspaceId}, ${id("Eve")}, 'Done', 'completed',
        '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')
  `;
  // Dee's date is 91 days away, one past the window.
  await sql`
    insert into crm.person_dates (workspace_id, person_id, kind, label, year,
      month, day, precision, is_year_approximate) values
      (${workspaceId}, ${id("Ada")}, 'birthday', null, 1990, 12, 22, 'full',
        false),
      (${workspaceId}, ${id("Bob")}, 'birthday', null, 1990, 12, 22, 'full',
        false),
      (${workspaceId}, ${id("Cy")}, 'anniversary', 'Moved in', 2001, 1, 10,
        'full', true),
      (${workspaceId}, ${id("Dee")}, 'first_met', null, null, 3, 23,
        'month_day', false)
  `;
  const remind = async (
    name: string,
    title: string,
    occursOn: string,
    status = "pending",
  ) => {
    const [reminder] = await sql<{ readonly id: string }[]>`
      with reminder as (
        insert into crm.reminders (workspace_id, person_id, target_kind, title,
          anchor_on)
        values (${workspaceId}, ${id(name)}, 'person', ${title}, ${occursOn})
        returning id
      )
      insert into crm.reminder_occurrences (workspace_id, reminder_id,
        member_id, occurs_on, deliver_at, status)
      select ${workspaceId}, reminder.id, ${owner.memberId}, ${occursOn},
        ${occursOn}::date::timestamptz, ${status}
      from reminder
      returning reminder_id::text as id
    `;
    return reminder!.id;
  };
  await remind("Bob", "Same day", "2026-12-22");
  await remind("Dee", "Skipped", "2026-12-23", "skipped");
  await remind("Dee", "Ask about the move", "2027-03-22");
  // A cadence's own reminder is the cadence, not a second thing coming up.
  const keepInTouch = await remind("Dee", "Keep in touch", "2026-12-24");
  await sql`
    insert into crm.stay_in_touch_cadences (workspace_id, person_id,
      interval_count, interval_unit, next_due_at, is_active, reminder_id)
    values
      (${workspaceId}, ${id("Dee")}, 2, 'week', '2026-12-24T00:00:00Z', true,
        ${keepInTouch}),
      (${workspaceId}, ${id("Eve")}, 1, 'month', '2026-12-01T00:00:00Z', false,
        null)
  `;

  const tokyo = await inTokyo(owner);
  try {
    const directoryFields = new Set(
      ("avatar,familyName,givenName,id,isPartial,isStarred,lifecycle," +
        "tagCount,tags").split(","),
    );
    const said = async (input: ListPeopleInput = {}) =>
      (await tokyo.list(input)).people.map((row) => [
        row.givenName,
        Object.fromEntries(
          Object.entries(row).filter(([field]) => !directoryFields.has(field)),
        ),
      ]);
    const birthday = {
      dateKind: "birthday",
      kind: "important-date",
      occursOn: "2026-12-22",
      title: "Birthday",
      years: 36,
    };
    assertEquals(
      canonicalJson(await said()),
      canonicalJson([
        ["Ada", {
          comingUp: {
            dueAt: "2026-12-21T20:00:00.000000Z",
            kind: "task",
            title: "Send the draft",
          },
          description: "Writes letters.",
          lastContactAt: "2026-12-01T10:00:00.000Z",
          occupation: { organizationName: "Engine Works", title: "Analyst" },
        }],
        ["Bob", { comingUp: birthday }],
        ["Cy", {
          comingUp: {
            dateKind: "anniversary",
            kind: "important-date",
            occursOn: "2027-01-10",
            title: "Moved in",
          },
        }],
        ["Dee", {
          cadence: {
            intervalCount: 2,
            intervalUnit: "week",
            nextDueAt: "2026-12-24T00:00:00.000000Z",
          },
          comingUp: {
            kind: "reminder",
            occursOn: "2027-03-22",
            title: "Ask about the move",
          },
        }],
        ["Eve", {}],
      ]),
      "each row carries only what is known, by the member's own day",
    );

    await sql`
      insert into crm.workspace_profile_modules (workspace_id, key, is_active)
      values (${workspaceId}, 'tasks', false), (${workspaceId}, 'work', false)
      on conflict (workspace_id, key) do update set is_active = false
    `;
    assertEquals(
      canonicalJson((await said({ limit: 1 }))[0]),
      canonicalJson(["Ada", {
        comingUp: birthday,
        description: "Writes letters.",
        lastContactAt: "2026-12-01T10:00:00.000Z",
      }]),
      "what the workspace turned off is left out",
    );
    assertEquals(
      canonicalJson(await said({ directoryOnly: true })),
      canonicalJson(["Ada", "Bob", "Cy", "Dee", "Eve"].map((name) => [
        name,
        {},
      ])),
      "a directory-only reader is told none of it",
    );
  } finally {
    await tokyo.close();
  }
});

Deno.test("[PEOPLE-010] the directory counts and filters who is due for contact by the member's day", async () => {
  const owner = await register("due");
  // Today ends at 15:00 UTC on the 22nd in Tokyo.
  const due: Readonly<Record<string, string | null>> = {
    Archived: "2026-11-01T00:00:00Z",
    Deleted: "2026-11-01T00:00:00Z",
    Nobody: null,
    Overdue: "2026-11-01T00:00:00Z",
    Paused: "2026-11-01T00:00:00Z",
    Tomorrow: "2026-12-22T15:00:00Z",
    Tonight: "2026-12-22T14:59:59Z",
  };
  for (const [name, at] of Object.entries(due)) {
    const personId = await person(owner, name);
    if (at !== null) {
      await sql`
        insert into crm.stay_in_touch_cadences (workspace_id, person_id,
          interval_count, interval_unit, next_due_at, is_active)
        values (${owner.workspaceId}, ${personId}, 1, 'month', ${at},
          ${name !== "Paused"})
      `;
    }
  }
  await sql`
    update crm.people set
      archived_at = case when given_name = 'Archived' then now() end,
      deleted_at = case when given_name = 'Deleted' then now() end
    where workspace_id = ${owner.workspaceId}
      and given_name in ('Archived', 'Deleted')
  `;

  const tokyo = await inTokyo(owner);
  try {
    const counted = async (input: ListPeopleInput) => {
      const page = await tokyo.list(input);
      return {
        names: page.people.map((row) => row.givenName),
        page,
        reachOutCount: page.reachOutCount,
        total: page.total,
      };
    };
    const everyone = await counted({ limit: 2 });
    assertEquals(
      [everyone.names, everyone.total, everyone.reachOutCount],
      [["Nobody", "Overdue"], 5, 2],
      "every active person is counted, not only the page",
    );
    const searched = await counted({ search: "tomorrow" });
    assertEquals(
      [searched.names, searched.total, searched.reachOutCount],
      [["Tomorrow"], 1, 2],
      "a filter narrows the total and never who is due",
    );

    const first = await counted({ limit: 1, reachOut: true });
    assertEquals([first.names, first.total], [["Overdue"], 2]);
    const next = await counted({
      cursor: first.page.nextCursor!,
      limit: 1,
      reachOut: true,
    });
    assertEquals(
      [
        next.names,
        "nextCursor" in next.page,
        "total" in next.page,
        "reachOutCount" in next.page,
      ],
      [["Tonight"], false, false, false],
      "the second page ends the list and repeats no count",
    );
    assertEquals(
      (await counted({ lifecycle: "archived", reachOut: true })).total,
      0,
      "an archived person is nobody to reach out to",
    );
    const token = await counted({ directoryOnly: true, limit: 2 });
    assertEquals(
      [token.total, "reachOutCount" in token.page],
      [5, false],
      "a directory-only reader is not told who is due",
    );
  } finally {
    await tokyo.close();
  }
});
