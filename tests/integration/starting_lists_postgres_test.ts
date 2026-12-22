/**
 * The lists a workspace starts with, against real PostgreSQL:
 *
 *  - provisioning writes them as the workspace's own ordinary entries;
 *  - an older workspace's empty list is filled by the first read that offers
 *    it, once, and without waiting for an import;
 *  - the last entry of a list cannot be deleted.
 */

import {
  CapturedVerificationMail,
  createConfiguredApiApp,
} from "../../apps/api/composition.ts";
import { browserSecurityPolicy } from "../../apps/api/security_config.ts";
import { STARTING_REMINDER_RULES } from "../../packages/backend/modules/planning/domain/starting_reminder_rules.ts";
import {
  STARTING_LISTS,
  type StartingList,
} from "../../packages/backend/modules/workspaces/domain/starting_lists.ts";
import { assert, assertEquals } from "../../packages/backend/testing/assert.ts";
import { apiSupport, type SignedInFixture } from "../support/api.ts";
import {
  clearStartingLists,
  holdRows,
  openSql,
  requireDatabaseUrl,
  waitingBehind,
} from "../support/database.ts";
import { createPerson } from "../support/fixtures.ts";

const databaseUrl = requireDatabaseUrl();
const sql = openSql(databaseUrl, { max: 3 });
const mail = new CapturedVerificationMail();
const configured = createConfiguredApiApp(
  databaseUrl,
  mail,
  browserSecurityPolicy("test", "http://localhost"),
);
const api = apiSupport(configured.app, mail, sql);

const SECTIONS = "/api/v1/settings/personalization";
const TABLES: Readonly<Record<StartingList, string>> = {
  "activity-types": "crm.activity_types",
  "contact-labels": "crm.contact_labels",
  "contact-method-types": "crm.contact_method_types",
  "gender-options": "crm.gender_options",
  "life-event-types": "crm.life_event_types",
};
const LISTS = Object.keys(TABLES) as StartingList[];

interface Entry {
  readonly capabilities: {
    readonly delete: boolean;
    readonly rename: boolean;
  };
  readonly daysBefore?: number;
  readonly id: string;
  readonly isActive: boolean;
  readonly name: string;
  readonly updatedAt: string;
}

const register = (name: string): Promise<SignedInFixture> =>
  api.register(`${name}-${crypto.randomUUID()}@example.test`, name);

/** The answer to a read, by its path below the version prefix. */
async function read(
  owner: SignedInFixture,
  path: string,
): Promise<Readonly<Record<string, unknown>>> {
  const response = await api.request(owner, path);
  assert(response.status === 200, `${path} answered ${response.status}`);
  return await response.json();
}

const listed = async (
  owner: SignedInFixture,
  section: string,
): Promise<readonly Entry[]> =>
  (await read(owner, `${SECTIONS}/${section}`)).entries as readonly Entry[];

const names = (entries: readonly { readonly name: string }[]): string[] =>
  entries.map((entry) => entry.name);

Deno.test({
  name: "A new workspace holds its starting lists as its own ordinary entries",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register("new-circle");
    // Counted before anything lists them, because a listing fills them too.
    for (const list of LISTS) {
      const [stored] = await sql<{ readonly count: number }[]>`
        select count(*)::int as count from ${sql(TABLES[list])}
        where workspace_id = ${owner.workspaceId}
      `;
      assertEquals(stored?.count, STARTING_LISTS[list].length, list);
    }
    const rules = await sql<
      { readonly daysBefore: number; readonly isActive: boolean }[]
    >`
      select days_before as "daysBefore", is_active as "isActive"
      from crm.reminder_rules where workspace_id = ${owner.workspaceId}
      order by days_before
    `;
    assertEquals([...rules], STARTING_REMINDER_RULES);

    for (const list of LISTS) {
      const entries = await listed(owner, list);
      const expected = names(STARTING_LISTS[list]);
      assertEquals(
        names(entries),
        // Contact labels keep no order of their own.
        list === "contact-labels" ? expected.toSorted() : expected,
        list,
      );
      assert(
        entries.every((entry) =>
          entry.isActive && entry.capabilities.delete &&
          entry.capabilities.rename
        ),
        `${list} belongs to the workspace`,
      );
    }
  },
});

Deno.test({
  name: "An older workspace's empty list is filled by the read that offers it",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register("older-circle");
    const person = `/api/v1/people/${await createPerson(api, owner, "Ada")}`;
    const reads: readonly (readonly [string, string, ...StartingList[]])[] = [
      ...LISTS.map((list) => [`${SECTIONS}/${list}`, "entries", list] as const),
      [
        `${person}/facts/contact-methods?includeOptions=true`,
        "options",
        "contact-method-types",
        "contact-labels",
      ],
      [
        `${person}/facts/addresses?includeOptions=true`,
        "options",
        "contact-labels",
      ],
      ["/api/v1/interaction-options", "activityTypes", "activity-types"],
      [
        "/api/v1/communication-options",
        "channelTypes",
        "contact-method-types",
      ],
      [person, "genderOptions", "gender-options"],
      [`${person}/life-events`, "types", "life-event-types"],
    ];
    for (const [path, key, ...lists] of reads) {
      await clearStartingLists(sql, owner.workspaceId);
      const offered = (await read(owner, path))[key] as readonly Entry[];
      assertEquals(
        names(offered).toSorted(),
        lists.flatMap((list) => names(STARTING_LISTS[list])).toSorted(),
        path,
      );
    }

    await clearStartingLists(sql, owner.workspaceId);
    assertEquals(
      (await listed(owner, "reminder-rules")).map((rule) => ({
        daysBefore: rule.daysBefore,
        isActive: rule.isActive,
      })),
      STARTING_REMINDER_RULES.map((rule) => ({ ...rule, isActive: false })),
      "the rules are offered without changing what the workspace is sent",
    );
  },
});

Deno.test({
  name: "A list is filled once, and never while it keeps an archived entry",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register("filled-once");
    await clearStartingLists(sql, owner.workspaceId);
    for (const section of ["activity-types", "reminder-rules"]) {
      await Promise.all(
        Array.from({ length: 4 }, () => listed(owner, section)),
      );
    }
    assertEquals(
      names(await listed(owner, "activity-types")),
      names(STARTING_LISTS["activity-types"]),
    );
    assertEquals(
      (await listed(owner, "reminder-rules")).length,
      STARTING_REMINDER_RULES.length,
    );

    await clearStartingLists(sql, owner.workspaceId);
    await sql`
      insert into crm.activity_types (workspace_id, name, is_archived)
      values (${owner.workspaceId}, 'Chess', true)
    `;
    assertEquals(names(await listed(owner, "activity-types")), ["Chess"]);
  },
});

Deno.test({
  name: "A read leaves an empty list to the import that is writing it",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register("importing");
    await clearStartingLists(sql, owner.workspaceId);
    await sql.begin(async (transaction) => {
      // What an import holds from its first record to its last.
      await transaction`
        select pg_advisory_xact_lock(hashtextextended(${owner.workspaceId}, 23))
      `;
      assertEquals(await listed(owner, "contact-method-types"), []);
    });
    assertEquals(
      (await listed(owner, "contact-method-types")).length,
      STARTING_LISTS["contact-method-types"].length,
    );
  },
});

Deno.test({
  name: "An import waits for the read that is filling a list, and adds no twin",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register("filling");
    await clearStartingLists(sql, owner.workspaceId);
    // Records, but no contact types.
    const staged = await api.request(
      owner,
      "/api/v1/imports/dry-runs",
      "POST",
      {
        source: {
          format: "monica-json",
          tables: {
            activity_type_categories: [
              { account_id: 1, id: 1, name: "Outdoors" },
            ],
            activity_types: [{
              account_id: 1,
              activity_type_category_id: 1,
              id: 1,
              name: "Walk",
            }],
            contacts: [{ account_id: 1, first_name: "Ada", id: 1 }],
          },
          version: 1,
        },
      },
    );
    assertEquals(staged.status, 201);
    const { importId } = await staged.json() as { readonly importId: string };
    // What such a read holds until it ends.
    const filling = await holdRows(databaseUrl, async (transaction) => {
      await transaction`
        select pg_advisory_xact_lock(hashtextextended(${owner.workspaceId}, 23))
      `;
      await transaction`
        insert into crm.activity_types (workspace_id, name)
        values (${owner.workspaceId}, 'Walk')
      `;
    });
    const committed = api.request(
      owner,
      `/api/v1/imports/${importId}/commit`,
      "POST",
      {
        confirmed: true,
        monicaChoices: { currencies: [], genders: [], timezone: "UTC" },
      },
    );
    await Promise.race([
      committed,
      waitingBehind(sql, filling.pid).catch(() => undefined),
    ]);
    await filling.release();
    assertEquals((await committed).status, 200);
    const stored = await sql<{ readonly name: string }[]>`
      select name from crm.activity_types
      where workspace_id = ${owner.workspaceId}
    `;
    assertEquals(names(stored), ["Walk"]);
  },
});

Deno.test({
  name: "The last entry of a list stays when its last two are deleted at once",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register("last-entry");
    const remove = (section: string, entry: Entry): Promise<Response> =>
      api.request(
        owner,
        `${SECTIONS}/${section}/${entry.id}?expectedUpdatedAt=${
          encodeURIComponent(entry.updatedAt)
        }`,
        "DELETE",
      );
    const [spare] = await listed(owner, "contact-labels");
    assert(
      spare && (await remove("contact-labels", spare)).status === 200,
      "an entry beside others is deleted",
    );
    for (const section of ["contact-labels", "reminder-rules"]) {
      const lastTwo = await listed(owner, section);
      assertEquals(lastTwo.length, 2, section);
      const answers = await Promise.all(
        lastTwo.map((entry) => remove(section, entry)),
      );
      assertEquals(
        answers.map((answer) => answer.status).toSorted(),
        [200, 409],
        section,
      );
      const refused = await answers.find((answer) => answer.status === 409)!
        .json();
      assertEquals(refused.code, "personalization_last_entry", section);
      assertEquals((await listed(owner, section)).length, 1, section);
    }
  },
});

Deno.test({
  name: "starting-list PostgreSQL resources close",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await sql.end();
    await configured.close();
  },
});
