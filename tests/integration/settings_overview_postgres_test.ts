/**
 * The settings overview against real PostgreSQL: each number is the one its
 * own settings page shows, for this workspace alone.
 *
 * Its final test closes the app and pools it loaded from
 * `settings.test-helper.ts`.
 */

import { assertEquals } from "../../packages/backend/testing/assert.ts";
import { settingsOverview } from "../../packages/contracts/schemas/settings.ts";
import { addMembership } from "../support/database.ts";
import {
  closeResources,
  type IdentityFixture,
  register,
  settingsRequest,
  signIn,
  sql,
} from "./settings.test-helper.ts";

const EMAIL = "overview-owner@example.test";

/** The served answer, held to the published contract. */
async function overview(owner: IdentityFixture): Promise<unknown> {
  const response = await settingsRequest(
    owner.cookie,
    "/api/v1/settings/overview",
  );
  assertEquals(response.status, 200, "the overview is served");
  return settingsOverview.parse(await response.json());
}

async function relationshipTypes(workspaceId: string): Promise<number> {
  const [row] = await sql<{ readonly count: number }[]>`
    select count(*)::int as count from crm.relationship_types
    where workspace_id = ${workspaceId}
  `;
  return row!.count;
}

/** One row of every kind the overview counts, and one it must leave out. */
async function fill(owner: IdentityFixture): Promise<void> {
  const { userId, workspaceId } = owner;
  const colleagues = await sql<{ readonly id: string }[]>`
    insert into crm.users (email, first_name)
    values (${`active-${workspaceId}@example.test`}, 'Active'),
      (${`suspended-${workspaceId}@example.test`}, 'Suspended')
    returning id::text
  `;
  await addMembership(sql, colleagues[0]!.id, workspaceId, "admin");
  await addMembership(
    sql,
    colleagues[1]!.id,
    workspaceId,
    "member",
    "suspended",
  );
  await sql`
    insert into crm.workspace_invitations
      (workspace_id, email, token_hash, status, expires_at)
    select ${workspaceId}::uuid, state || '@example.test',
      state || ${workspaceId}::text, split_part(state, '-', 1), expires_at
    from (values
      ('pending', now() + interval '1 day'),
      ('pending-late', now() - interval '1 day'),
      ('revoked', now() + interval '1 day')
    ) as invitation(state, expires_at)
  `;
  await sql`
    update crm.contact_method_types set is_archived = true
    where workspace_id = ${workspaceId} and name = 'Telegram'
  `;
  await sql`
    update crm.relationship_types set is_archived = true
    where workspace_id = ${workspaceId} and forward_label = 'parent'
  `;
  await sql`
    insert into crm.tags (workspace_id, name, slug)
    values (${workspaceId}, 'Climbing', 'climbing'),
      (${workspaceId}, 'Choir', 'choir')
  `;
  await sql`
    insert into crm.files (workspace_id, byte_size, status, deleted_at)
    values (${workspaceId}, 1200, 'available', null),
      (${workspaceId}, null, 'missing', null),
      (${workspaceId}, 500, 'deleted', now())
  `;
  await sql`
    insert into crm.data_exports (workspace_id, format, status, completed_at)
    values (${workspaceId}, 'json', 'completed', '2026-10-01T08:00:00Z'),
      (${workspaceId}, 'csv', 'expired', '2026-11-02T08:30:00Z'),
      (${workspaceId}, 'csv', 'failed', null)
  `;
  await sql`
    insert into crm.data_imports
      (workspace_id, source_system, status, completed_at)
    values (${workspaceId}, 'vcard', 'completed', '2026-09-03T12:00:00Z'),
      (${workspaceId}, 'vcard', 'dry_run', null)
  `;
  await sql`
    insert into crm.api_tokens
      (user_id, workspace_id, name, token_hash, scopes, expires_at, revoked_at)
    values
      (${userId}, ${workspaceId}, 'Live', ${`live-${workspaceId}`},
        array['people:read'], now() + interval '1 day', null),
      (${userId}, ${workspaceId}, 'Expired', ${`expired-${workspaceId}`},
        array['people:read'], now() - interval '1 day', null),
      (${userId}, ${workspaceId}, 'Revoked', ${`revoked-${workspaceId}`},
        array['people:read'], null, now()),
      (${userId}, ${workspaceId}, 'Calendar feed', ${`feed-${workspaceId}`},
        array['calendar.read'], null, null)
  `;
}

Deno.test({
  name:
    "[AUTH-004] the settings overview counts what each settings page lists, in this workspace alone",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register(EMAIL, "Overview circle");
    const foreign = await register(
      "overview-foreign@example.test",
      "Another circle",
    );
    // The browser asking and one more are signed in; one signed out, and one
    // session ran out.
    for (let browser = 0; browser < 3; browser++) await signIn(EMAIL);
    await sql`
      update crm.user_sessions set
        revoked_at = case place when 1 then now() end,
        expires_at = case place when 2 then now() else expires_at end
      from (
        select id as session_id,
          row_number() over (order by created_at desc) as place
        from crm.user_sessions
        where user_id = ${owner.userId} and purpose = 'authenticated'
      ) as signed_in
      where id = session_id and place < 3
    `;
    await sql`
      update crm.workspace_settings set default_currency_code = 'EUR',
        default_reminder_time = '09:30', default_timezone = 'Europe/Belgrade'
      where workspace_id = ${owner.workspaceId}
    `;
    for (const workspace of [owner, foreign]) await fill(workspace);

    assertEquals(await overview(owner), {
      status: "ready",
      profile: { name: "Test Member", email: EMAIL },
      preferences: {
        locale: "en",
        timezone: "Europe/Belgrade",
        measurementSystem: "metric",
      },
      sessions: 2,
      workspace: {
        name: "Overview circle",
        defaultCurrency: "EUR",
        defaultReminderTime: "09:30",
        timezone: "Europe/Belgrade",
      },
      lists: {
        contactMethodTypes: 9,
        relationshipTypes: await relationshipTypes(owner.workspaceId) - 1,
        tags: 2,
      },
      members: { active: 2, invited: 1 },
      files: { count: 2, bytes: 1200 },
      lastExportAt: "2026-11-02T08:30:00.000000Z",
      lastImportAt: "2026-09-03T12:00:00.000000Z",
      apiTokens: 1,
    });
  },
});

Deno.test({
  name:
    "[AUTH-004] a new workspace's overview leaves out what nobody has chosen or done yet",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const email = "overview-new@example.test";
    const owner = await register(email, "New circle");
    assertEquals(await overview(owner), {
      status: "ready",
      profile: { name: "Test Member", email },
      preferences: {
        locale: "en",
        timezone: "UTC",
        measurementSystem: "metric",
      },
      sessions: 1,
      workspace: {
        name: "New circle",
        defaultReminderTime: "12:00",
        timezone: "UTC",
      },
      lists: {
        contactMethodTypes: 10,
        relationshipTypes: await relationshipTypes(owner.workspaceId),
        tags: 0,
      },
      members: { active: 1, invited: 0 },
      files: { count: 0, bytes: 0 },
      apiTokens: 0,
    });
  },
});

Deno.test({
  name: "settings overview PostgreSQL resources close",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: closeResources,
});
