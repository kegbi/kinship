/**
 * Workspace personalization (split from `settings_postgres_test.ts`,
 * GAP-035).
 *
 * Its final test closes the app and pools it loaded from
 * `settings.test-helper.ts`.
 */

import { assert, assertEquals } from "../../packages/backend/testing/assert.ts";
import { clearStartingLists } from "../support/database.ts";
import {
  addMembership,
  configured,
  register,
  settingsRequest,
  signIn,
  sql,
} from "./settings.test-helper.ts";

Deno.test({
  name:
    "WORKSPACE-003 real PostgreSQL personalization is tenant-safe, reference-safe, and atomic",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register(
      "personalization-owner@example.test",
      "Personalization circle",
    );
    await clearStartingLists(sql, owner.workspaceId);
    const memberIdentity = await register(
      "personalization-member@example.test",
      "Member personalization home",
    );
    await addMembership(memberIdentity, owner.workspaceId, "member");
    const memberSignIn = await signIn(
      "personalization-member@example.test",
      owner.workspaceId,
    );
    const memberCookie = memberSignIn.headers.get("set-cookie")?.split(";")[0];
    assert(memberCookie, "member session created");
    assert(
      (await settingsRequest(
        memberCookie,
        "/api/v1/settings/personalization/tags",
        { workspaceId: owner.workspaceId },
      )).status === 403,
      "ordinary member cannot manage personalization",
    );

    const created = await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/tags",
      { body: { name: "Close friends" }, method: "POST" },
    );
    assert(created.status === 200, "owner creates workspace tag");
    const createdBody = await created.json() as {
      readonly entry: { readonly id: string; readonly updatedAt: string };
    };
    assert(
      (await settingsRequest(
        owner.cookie,
        "/api/v1/settings/personalization/tags",
        { body: { name: " close FRIENDS " }, method: "POST" },
      )).status === 409,
      "case-insensitive duplicate is rejected",
    );
    const replacement = await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/tags",
      { body: { name: "Trusted people" }, method: "POST" },
    );
    const replacementBody = await replacement.json() as {
      readonly entry: { readonly id: string };
    };
    const personId = crypto.randomUUID();
    await sql`insert into crm.people (id, workspace_id, given_name)
      values (${personId}, ${owner.workspaceId}, 'Tagged')`;
    await sql`insert into crm.person_tags (person_id, tag_id, workspace_id)
      values (${personId}, ${createdBody.entry.id}, (select scope.workspace_id from crm.people scope where scope.id = ${personId}::uuid))`;
    const impact = await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/tags",
    );
    const impactBody = await impact.json() as {
      readonly entries: readonly {
        readonly id: string;
        readonly referenceCount: number;
      }[];
    };
    assert(
      impactBody.entries.find((item) => item.id === createdBody.entry.id)
        ?.referenceCount === 1,
      "impact count is returned before deletion",
    );
    const deletePath =
      `/api/v1/settings/personalization/tags/${createdBody.entry.id}?expectedUpdatedAt=${
        encodeURIComponent(createdBody.entry.updatedAt)
      }`;
    assert(
      (await settingsRequest(owner.cookie, deletePath, { method: "DELETE" }))
        .status === 409,
      "in-use option requires replacement",
    );
    assert(
      (await settingsRequest(
        owner.cookie,
        `${deletePath}&replacementId=${replacementBody.entry.id}`,
        { method: "DELETE" },
      )).status === 200,
      "same-workspace replacement and deletion succeeds",
    );
    const [assignment] = await sql<{ readonly tagId: string }[]>`
      select tag_id::text as "tagId" from crm.person_tags where person_id = ${personId}
    `;
    assert(
      assignment?.tagId === replacementBody.entry.id,
      "person history is retained under replacement tag",
    );
    const stale = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/tags/${replacementBody.entry.id}`,
      {
        body: {
          expectedUpdatedAt: createdBody.entry.updatedAt,
          name: "Stale rename",
        },
        method: "PATCH",
      },
    );
    assert(stale.status === 409, "stale mutation is rejected");
    const [audit] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'
    `;
    assert(
      audit?.count === 3,
      "each committed change has one governance audit",
    );

    const createOption = async (
      section: string,
      body: Record<string, unknown>,
    ): Promise<{ readonly id: string; readonly updatedAt: string }> => {
      const response = await settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/${section}`,
        { body, method: "POST" },
      );
      assert(response.status === 200, `${section} option creates`);
      return (await response.json() as {
        readonly entry: { readonly id: string; readonly updatedAt: string };
      }).entry;
    };
    const referenceCount = async (
      section: string,
      id: string,
    ): Promise<number> => {
      const response = await settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/${section}`,
      );
      assert(response.status === 200, `${section} lists`);
      const body = await response.json() as {
        readonly entries: readonly {
          readonly id: string;
          readonly referenceCount: number;
        }[];
      };
      return body.entries.find((entry) => entry.id === id)?.referenceCount ??
        -1;
    };
    const listedEntry = async (
      section: string,
      id: string,
    ): Promise<
      {
        readonly forwardLabel?: string;
        readonly name: string;
        readonly reverseLabel?: string;
        readonly updatedAt: string;
      } | undefined
    > => {
      const response = await settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/${section}`,
      );
      assert(response.status === 200, `${section} lists after mutation`);
      const body = await response.json() as {
        readonly entries: readonly {
          readonly forwardLabel?: string;
          readonly id: string;
          readonly name: string;
          readonly reverseLabel?: string;
          readonly updatedAt: string;
        }[];
      };
      return body.entries.find((entry) => entry.id === id);
    };
    const personalizationAuditCount = async (): Promise<number> => {
      const [row] = await sql<{ readonly count: number }[]>`
        select count(*)::int as count from crm.audit_events
        where workspace_id = ${owner.workspaceId}
          and action = 'workspace-personalization-updated'`;
      return row?.count ?? -1;
    };
    const waitForBlockedOperation = async (
      label: string,
      minimum = 1,
    ): Promise<void> => {
      const deadline = Date.now() + 3_000;
      while (Date.now() < deadline) {
        const [waiting] = await sql<{ readonly count: number }[]>`
          select count(*)::int as count from pg_stat_activity
            where datname = current_database() and pid <> pg_backend_pid()
              and state = 'active' and wait_event_type = 'Lock'`;
        if ((waiting?.count ?? 0) >= minimum) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error(`${label} did not reach its database lock boundary`);
    };
    const settleWithin = <T>(
      promise: Promise<T>,
      label: string,
    ): Promise<T> => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`${label} did not settle after release`)),
          3_000,
        );
      });
      return Promise.race([promise, deadline]).finally(() => {
        if (timeout !== undefined) clearTimeout(timeout);
      });
    };

    const assignmentFirstSource = await createOption("tags", {
      name: "Assignment-first source",
    });
    const assignmentFirstTarget = await createOption("tags", {
      name: "Assignment-first target",
    });
    const assignmentFirstPerson = crypto.randomUUID();
    await sql`insert into crm.people (id, workspace_id, given_name)
      values (${assignmentFirstPerson}, ${owner.workspaceId}, 'Assignment first')`;
    const [auditBeforeAssignmentFirst] = await sql<
      { readonly count: number }[]
    >`select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    let assignmentInserted!: () => void;
    const assignmentReady = new Promise<void>((resolve) => {
      assignmentInserted = resolve;
    });
    let releaseAssignment!: () => void;
    const assignmentRelease = new Promise<void>((resolve) => {
      releaseAssignment = resolve;
    });
    const assignmentTransaction = sql.begin(async (transaction) => {
      await transaction`insert into crm.person_tags (person_id, tag_id, workspace_id)
        values (${assignmentFirstPerson}, ${assignmentFirstSource.id}, (select scope.workspace_id from crm.people scope where scope.id = ${assignmentFirstPerson}::uuid))`;
      assignmentInserted();
      await assignmentRelease;
    });
    await assignmentReady;
    const assignmentFirstReplacement = settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/tags/${assignmentFirstSource.id}?expectedUpdatedAt=${
        encodeURIComponent(assignmentFirstSource.updatedAt)
      }&replacementId=${assignmentFirstTarget.id}`,
      { method: "DELETE" },
    );
    await waitForBlockedOperation("assignment-first replacement");
    releaseAssignment();
    const assignmentFirstResponse = await assignmentFirstReplacement;
    await assignmentTransaction;
    const assignmentFirstRows = await sql<{ readonly tagId: string }[]>`
      select tag_id::text as "tagId" from crm.person_tags
      where person_id = ${assignmentFirstPerson} order by tag_id`;
    const [assignmentFirstSourceAfter] = await sql<
      { readonly present: boolean }[]
    >`select exists(select 1 from crm.tags
      where id = ${assignmentFirstSource.id}) as present`;
    const [auditAfterAssignmentFirst] = await sql<
      { readonly count: number }[]
    >`select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    assert(
      assignmentFirstResponse.status === 200 &&
        assignmentFirstRows.length === 1 &&
        assignmentFirstRows[0]?.tagId === assignmentFirstTarget.id &&
        assignmentFirstSourceAfter?.present === false &&
        auditAfterAssignmentFirst?.count ===
          (auditBeforeAssignmentFirst?.count ?? 0) + 1,
      "assignment-first tag replacement moves the committed assignment exactly once",
    );

    const replacementFirstSource = await createOption("tags", {
      name: "Replacement-first source",
    });
    const replacementFirstTarget = await createOption("tags", {
      name: "Replacement-first target",
    });
    const replacementFirstPerson = crypto.randomUUID();
    await sql`insert into crm.people (id, workspace_id, given_name)
      values (${replacementFirstPerson}, ${owner.workspaceId}, 'Replacement first')`;
    let tagRowsLocked!: () => void;
    const tagRowLockReady = new Promise<void>((resolve) => {
      tagRowsLocked = resolve;
    });
    let releaseTagRows!: () => void;
    const tagRowRelease = new Promise<void>((resolve) => {
      releaseTagRows = resolve;
    });
    const tagRowGate = sql.begin(async (transaction) => {
      await transaction`select id from crm.tags
        where id in (${replacementFirstSource.id}, ${replacementFirstTarget.id})
        order by id for update`;
      tagRowsLocked();
      await tagRowRelease;
    });
    await tagRowLockReady;
    const [auditBeforeReplacementFirst] = await sql<
      { readonly count: number }[]
    >`select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const replacementFirstOperation = settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/tags/${replacementFirstSource.id}?expectedUpdatedAt=${
        encodeURIComponent(replacementFirstSource.updatedAt)
      }&replacementId=${replacementFirstTarget.id}`,
      { method: "DELETE" },
    );
    await waitForBlockedOperation("replacement-first replacement");
    const replacementFirstAssignment = sql`insert into crm.person_tags
      (person_id, tag_id, workspace_id) values
      (${replacementFirstPerson}, ${replacementFirstSource.id}, (select scope.workspace_id from crm.people scope where scope.id = ${replacementFirstPerson}::uuid))`
      .then(
        () => "inserted" as const,
        () => "rejected" as const,
      );
    await waitForBlockedOperation("replacement-first assignment", 2);
    releaseTagRows();
    const [replacementFirstResponse, replacementFirstAssignmentOutcome] =
      await Promise.all([
        settleWithin(
          replacementFirstOperation,
          "replacement-first replacement",
        ),
        settleWithin(
          replacementFirstAssignment,
          "replacement-first assignment",
        ),
        settleWithin(tagRowGate, "replacement-first row-lock gate"),
      ]);
    const replacementFirstRows = await sql<{ readonly tagId: string }[]>`
      select tag_id::text as "tagId" from crm.person_tags
      where person_id = ${replacementFirstPerson} order by tag_id`;
    const [replacementFirstSourceAfter] = await sql<
      { readonly present: boolean }[]
    >`select exists(select 1 from crm.tags
      where id = ${replacementFirstSource.id}) as present`;
    const [auditAfterReplacementFirst] = await sql<
      { readonly count: number }[]
    >`select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const rejectedWithoutAssignment =
      replacementFirstAssignmentOutcome === "rejected" &&
      replacementFirstRows.length === 0;
    const insertedThenMoved =
      replacementFirstAssignmentOutcome === "inserted" &&
      replacementFirstRows.length === 1 &&
      replacementFirstRows[0]?.tagId === replacementFirstTarget.id;
    assert(
      replacementFirstResponse.status === 200 &&
        (rejectedWithoutAssignment || insertedThenMoved) &&
        replacementFirstRows.every((row) =>
          row.tagId !== replacementFirstSource.id
        ) &&
        replacementFirstSourceAfter?.present === false &&
        auditAfterReplacementFirst?.count ===
          (auditBeforeReplacementFirst?.count ?? 0) + 1,
      "replacement-first tag deletion retains every valid linearization without loss",
    );

    const reminder = await createOption("reminder-rules", { daysBefore: 7 });
    const reminderList = await (await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/reminder-rules",
    )).json() as {
      readonly entries: readonly {
        readonly daysBefore: number;
        readonly kind: string;
        readonly name: string;
      }[];
    };
    assert(
      reminderList.entries.length === 1 &&
        reminderList.entries[0]?.daysBefore === 7 &&
        reminderList.entries[0]?.kind === "reminder-rule" &&
        reminderList.entries[0]?.name === "7 days before",
      "Planning returns real reminder_rules rows without fabricated recurrence values",
    );
    const reminderCapabilityList = await (await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/reminder-rules",
    )).json() as {
      readonly entries: readonly {
        readonly capabilities: { readonly editValue: boolean };
      }[];
    };
    assert(
      reminderCapabilityList.entries[0]?.capabilities.editValue === true,
      "reminder rule declares exact lead-time editing capability",
    );
    const editedReminder = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/reminder-rules/${reminder.id}`,
      {
        body: { daysBefore: 3, expectedUpdatedAt: reminder.updatedAt },
        method: "PATCH",
      },
    );
    const editedReminderBody = await editedReminder.json() as {
      readonly entry: {
        readonly daysBefore: number;
        readonly name: string;
        readonly updatedAt: string;
      };
    };
    assert(
      editedReminder.status === 200 &&
        editedReminderBody.entry.daysBefore === 3 &&
        editedReminderBody.entry.name === "3 days before",
      "reminder lead time edits through Planning and is returned authoritatively",
    );
    const persistedReminder = await (await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/reminder-rules",
    )).json() as {
      readonly entries: readonly { readonly daysBefore: number }[];
    };
    assert(
      persistedReminder.entries[0]?.daysBefore === 3,
      "edited reminder lead time persists",
    );
    const disabledReminder = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/reminder-rules/${reminder.id}`,
      {
        body: {
          expectedUpdatedAt: editedReminderBody.entry.updatedAt,
          isActive: false,
        },
        method: "PATCH",
      },
    );
    assert(disabledReminder.status === 200, "reminder delivery rule disables");

    const [profileAuditBefore] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const invalidProfileModule = await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/profile-modules",
      { body: { name: " !!! " }, method: "POST" },
    );
    const [invalidModuleCount] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.workspace_profile_modules
      where workspace_id = ${owner.workspaceId} and name = '!!!'`;
    const [profileAuditAfterInvalid] = await sql<
      { readonly count: number }[]
    >`select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    assert(
      invalidProfileModule.status === 400 && invalidModuleCount?.count === 0 &&
        profileAuditAfterInvalid?.count === profileAuditBefore?.count,
      "profile module rejects an empty derived key without row or audit",
    );
    const profileModule = await createOption("profile-modules", {
      name: "Social profiles",
    });
    const equivalentProfileModule = await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/profile-modules",
      { body: { name: "Social-profiles" }, method: "POST" },
    );
    const [equivalentModuleCount] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.workspace_profile_modules
      where workspace_id = ${owner.workspaceId} and key = 'social-profiles'`;
    assert(
      equivalentProfileModule.status === 409 &&
        equivalentModuleCount?.count === 1,
      "equivalent profile module keys return a stable conflict",
    );
    const renamedProfileModule = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/profile-modules/${profileModule.id}`,
      {
        body: {
          expectedUpdatedAt: profileModule.updatedAt,
          name: "Ways to connect",
        },
        method: "PATCH",
      },
    );
    const [renamedModuleRow] = await sql<
      { readonly key: string; readonly name: string }[]
    >`select key, name from crm.workspace_profile_modules
      where id = ${profileModule.id}`;
    assert(
      renamedProfileModule.status === 200 &&
        renamedModuleRow?.key === "social-profiles" &&
        renamedModuleRow.name === "Ways to connect",
      "profile module display rename preserves its stable create-time key",
    );
    const [concurrentAuditBefore] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const concurrentEquivalent = await Promise.all([
      settingsRequest(
        owner.cookie,
        "/api/v1/settings/personalization/profile-modules",
        { body: { name: "Review contacts" }, method: "POST" },
      ),
      settingsRequest(
        owner.cookie,
        "/api/v1/settings/personalization/profile-modules",
        { body: { name: "Review-contacts" }, method: "POST" },
      ),
    ]);
    const [concurrentModuleCount] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.workspace_profile_modules
      where workspace_id = ${owner.workspaceId} and key = 'review-contacts'`;
    const [concurrentAuditAfter] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    assert(
      concurrentEquivalent.map((response) => response.status).sort().join(
            ",",
          ) ===
          "200,409" &&
        concurrentModuleCount?.count === 1 &&
        concurrentAuditAfter?.count === (concurrentAuditBefore?.count ?? 0) + 1,
      "concurrent equivalent module keys have one audited winner",
    );

    const duplicateUpdateSections = [
      "profile-modules",
      "gender-options",
      "contact-method-types",
      "contact-labels",
      "activity-types",
      "life-event-types",
    ] as const;
    for (const [index, section] of duplicateUpdateSections.entries()) {
      const sourceName = `Rename source ${index}`;
      const targetName = `Rename target ${index}`;
      const source = await createOption(section, {
        name: sourceName,
        ...(section === "contact-labels" ? {} : { sortOrder: index + 20 }),
      });
      await createOption(section, {
        name: targetName,
        ...(section === "contact-labels" ? {} : { sortOrder: index + 40 }),
      });
      const auditBeforeCollision = await personalizationAuditCount();
      const collision = await settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/${section}/${source.id}`,
        {
          body: {
            expectedUpdatedAt: source.updatedAt,
            name: targetName.toUpperCase(),
          },
          method: "PATCH",
        },
      );
      const sourceAfterCollision = await listedEntry(section, source.id);
      assert(
        collision.status === 409 &&
          sourceAfterCollision?.name === sourceName &&
          sourceAfterCollision.updatedAt === source.updatedAt &&
          await personalizationAuditCount() === auditBeforeCollision,
        `${section} duplicate rename preserves row version and audit`,
      );
    }

    const concurrentRenameA = await createOption("contact-labels", {
      name: "Concurrent label A",
    });
    const concurrentRenameB = await createOption("contact-labels", {
      name: "Concurrent label B",
    });
    const auditBeforeConcurrentRename = await personalizationAuditCount();
    const concurrentRenames = await Promise.all([
      settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/contact-labels/${concurrentRenameA.id}`,
        {
          body: {
            expectedUpdatedAt: concurrentRenameA.updatedAt,
            name: "Concurrent shared label",
          },
          method: "PATCH",
        },
      ),
      settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/contact-labels/${concurrentRenameB.id}`,
        {
          body: {
            expectedUpdatedAt: concurrentRenameB.updatedAt,
            name: "Concurrent shared label",
          },
          method: "PATCH",
        },
      ),
    ]);
    const concurrentRenameAfterA = await listedEntry(
      "contact-labels",
      concurrentRenameA.id,
    );
    const concurrentRenameAfterB = await listedEntry(
      "contact-labels",
      concurrentRenameB.id,
    );
    const concurrentWinners = [concurrentRenameAfterA, concurrentRenameAfterB]
      .filter((entry) => entry?.name === "Concurrent shared label");
    const concurrentLoserUnchanged =
      concurrentRenameAfterA?.name === "Concurrent label A"
        ? concurrentRenameAfterA.updatedAt === concurrentRenameA.updatedAt
        : concurrentRenameAfterB?.name === "Concurrent label B" &&
          concurrentRenameAfterB.updatedAt === concurrentRenameB.updatedAt;
    assert(
      concurrentRenames.map((response) => response.status).sort().join(",") ===
          "200,409" &&
        concurrentWinners.length === 1 &&
        concurrentLoserUnchanged &&
        await personalizationAuditCount() === auditBeforeConcurrentRename + 1,
      "concurrent normalized renames have one winner and preserve the loser",
    );

    const tagRenameSource = await createOption("tags", {
      name: "Tag rename source",
    });
    await createOption("tags", { name: "Tag rename target" });
    const tagAuditBefore = await personalizationAuditCount();
    const tagRenameCollision = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/tags/${tagRenameSource.id}`,
      {
        body: {
          expectedUpdatedAt: tagRenameSource.updatedAt,
          name: "TAG RENAME TARGET",
        },
        method: "PATCH",
      },
    );
    assert(
      tagRenameCollision.status === 409 &&
        (await listedEntry("tags", tagRenameSource.id))?.updatedAt ===
          tagRenameSource.updatedAt &&
        await personalizationAuditCount() === tagAuditBefore,
      "People tag update keeps its own normalized uniqueness semantics",
    );

    const reminderCollisionSource = await createOption("reminder-rules", {
      daysBefore: 31,
    });
    await createOption("reminder-rules", { daysBefore: 32 });
    const reminderAuditBefore = await personalizationAuditCount();
    const reminderCollision = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/reminder-rules/${reminderCollisionSource.id}`,
      {
        body: {
          daysBefore: 32,
          expectedUpdatedAt: reminderCollisionSource.updatedAt,
        },
        method: "PATCH",
      },
    );
    assert(
      reminderCollision.status === 409 &&
        (await listedEntry("reminder-rules", reminderCollisionSource.id))
            ?.updatedAt === reminderCollisionSource.updatedAt &&
        await personalizationAuditCount() === reminderAuditBefore,
      "Planning reminder update keeps its own lead-time uniqueness semantics",
    );

    const concurrentTagA = await createOption("tags", {
      name: "Concurrent tag rename A",
    });
    const concurrentTagB = await createOption("tags", {
      name: "Concurrent tag rename B",
    });
    const concurrentTagAudit = await personalizationAuditCount();
    const concurrentTagRenames = await Promise.all([
      settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/tags/${concurrentTagA.id}`,
        {
          body: {
            expectedUpdatedAt: concurrentTagA.updatedAt,
            name: "Concurrent tag winner",
          },
          method: "PATCH",
        },
      ),
      settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/tags/${concurrentTagB.id}`,
        {
          body: {
            expectedUpdatedAt: concurrentTagB.updatedAt,
            name: "concurrent TAG winner",
          },
          method: "PATCH",
        },
      ),
    ]);
    assert(
      concurrentTagRenames.map((response) => response.status).sort().join(
            ",",
          ) === "200,409" &&
        await personalizationAuditCount() === concurrentTagAudit + 1,
      "concurrent People tag renames have one normalized winner",
    );

    const concurrentReminderAudit = await personalizationAuditCount();
    const concurrentReminderCreates = await Promise.all([
      settingsRequest(
        owner.cookie,
        "/api/v1/settings/personalization/reminder-rules",
        { body: { daysBefore: 340 }, method: "POST" },
      ),
      settingsRequest(
        owner.cookie,
        "/api/v1/settings/personalization/reminder-rules",
        { body: { daysBefore: 340 }, method: "POST" },
      ),
    ]);
    assert(
      concurrentReminderCreates.map((response) => response.status).sort().join(
            ",",
          ) === "200,409" &&
        await personalizationAuditCount() === concurrentReminderAudit + 1,
      "concurrent Planning rule creates have one winner",
    );

    const staleReminder = await createOption("reminder-rules", {
      daysBefore: 341,
    });
    const staleReminderAudit = await personalizationAuditCount();
    let releaseStaleReminder!: () => void;
    let staleReminderLocked!: () => void;
    const staleReminderReady = new Promise<void>((resolve) => {
      staleReminderLocked = resolve;
    });
    const staleReminderRelease = new Promise<void>((resolve) => {
      releaseStaleReminder = resolve;
    });
    const staleReminderGate = sql.begin(async (transaction) => {
      await transaction`select id from crm.reminder_rules
        where id = ${staleReminder.id}::uuid for update`;
      staleReminderLocked();
      await staleReminderRelease;
      await transaction`update crm.reminder_rules set days_before = 342,
        updated_at = clock_timestamp() where id = ${staleReminder.id}::uuid`;
    });
    await staleReminderReady;
    const staleReminderRequest = settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/reminder-rules/${staleReminder.id}`,
      {
        body: {
          daysBefore: 343,
          expectedUpdatedAt: staleReminder.updatedAt,
        },
        method: "PATCH",
      },
    );
    await waitForBlockedOperation("Planning stale current-row update");
    releaseStaleReminder();
    const [staleReminderResponse] = await Promise.all([
      settleWithin(staleReminderRequest, "Planning stale update"),
      settleWithin(staleReminderGate, "Planning current-row lock gate"),
    ]);
    const [staleReminderRow] = await sql<
      { readonly daysBefore: number; readonly updatedAt: string }[]
    >`select days_before::int as "daysBefore", updated_at::text as "updatedAt"
      from crm.reminder_rules where id = ${staleReminder.id}::uuid`;
    assert(
      staleReminderResponse.status === 409 &&
        staleReminderRow?.daysBefore === 342 &&
        staleReminderRow.updatedAt.replace(" ", "T").replace(/\+00$/, "Z") !==
          staleReminder.updatedAt &&
        await personalizationAuditCount() === staleReminderAudit,
      "Planning locks the current rule before stale validation and preserves the winner",
    );

    const rawTagAudit = await personalizationAuditCount();
    let releaseRawTag!: () => void;
    let rawTagInserted!: () => void;
    const rawTagReady = new Promise<void>((resolve) => {
      rawTagInserted = resolve;
    });
    const rawTagRelease = new Promise<void>((resolve) => {
      releaseRawTag = resolve;
    });
    const rawTagGate = sql.begin(async (transaction) => {
      await transaction`insert into crm.tags (workspace_id, name, slug)
        values (${owner.workspaceId}::uuid, 'Raw tag winner', 'raw-tag-winner')`;
      rawTagInserted();
      await rawTagRelease;
    });
    await rawTagReady;
    const rawTagRequest = settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/tags",
      { body: { name: "Raw tag winner" }, method: "POST" },
    );
    await waitForBlockedOperation("People raw tag unique race");
    releaseRawTag();
    const [rawTagResponse] = await Promise.all([
      settleWithin(rawTagRequest, "People raw tag conflict"),
      settleWithin(rawTagGate, "People raw tag gate"),
    ]);
    const [rawTagRows] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.tags
      where workspace_id = ${owner.workspaceId}::uuid and slug = 'raw-tag-winner'`;
    assert(
      rawTagResponse.status === 409 && rawTagRows?.count === 1 &&
        await personalizationAuditCount() === rawTagAudit,
      "People contains a non-cooperating unique race as a stable conflict",
    );

    const rawReminderSource = await createOption("reminder-rules", {
      daysBefore: 344,
    });
    const rawReminderTarget = await createOption("reminder-rules", {
      daysBefore: 345,
    });
    const rawReminderAudit = await personalizationAuditCount();
    let releaseRawReminder!: () => void;
    let rawReminderUpdated!: () => void;
    const rawReminderReady = new Promise<void>((resolve) => {
      rawReminderUpdated = resolve;
    });
    const rawReminderRelease = new Promise<void>((resolve) => {
      releaseRawReminder = resolve;
    });
    const rawReminderGate = sql.begin(async (transaction) => {
      await transaction`update crm.reminder_rules set days_before = 346,
        updated_at = clock_timestamp()
        where id = ${rawReminderTarget.id}::uuid`;
      rawReminderUpdated();
      await rawReminderRelease;
    });
    await rawReminderReady;
    const rawReminderRequest = settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/reminder-rules/${rawReminderSource.id}`,
      {
        body: {
          daysBefore: 346,
          expectedUpdatedAt: rawReminderSource.updatedAt,
        },
        method: "PATCH",
      },
    );
    await waitForBlockedOperation("Planning raw unique race");
    releaseRawReminder();
    const [rawReminderResponse] = await Promise.all([
      settleWithin(rawReminderRequest, "Planning raw conflict"),
      settleWithin(rawReminderGate, "Planning raw update gate"),
    ]);
    const [rawReminderSourceRow] = await sql<
      { readonly daysBefore: number; readonly updatedAt: string }[]
    >`select days_before::int as "daysBefore", updated_at::text as "updatedAt"
      from crm.reminder_rules where id = ${rawReminderSource.id}::uuid`;
    assert(
      rawReminderResponse.status === 409 &&
        rawReminderSourceRow?.daysBefore === 344 &&
        rawReminderSourceRow.updatedAt.replace(" ", "T").replace(
            /\+00$/,
            "Z",
          ) ===
          rawReminderSource.updatedAt &&
        await personalizationAuditCount() === rawReminderAudit,
      "Planning rolls back a non-cooperating unique race without version or audit",
    );

    const invalidReminder = await createOption("reminder-rules", {
      daysBefore: 33,
    });
    const invalidReminderAudit = await personalizationAuditCount();
    const invalidReminderUpdate = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/reminder-rules/${invalidReminder.id}`,
      {
        body: {
          expectedUpdatedAt: invalidReminder.updatedAt,
          isDefault: true,
          name: "Ignored reminder name",
          sortOrder: 99,
        },
        method: "PATCH",
      },
    );
    assert(
      invalidReminderUpdate.status === 400 &&
        (await listedEntry("reminder-rules", invalidReminder.id))?.updatedAt ===
          invalidReminder.updatedAt &&
        await personalizationAuditCount() === invalidReminderAudit,
      "unsupported reminder fields do not change version or audit",
    );

    const invalidRelationship = await createOption("relationship-types", {
      forwardLabel: "Strict source",
      reverseLabel: "Strict reverse",
    });
    const invalidRelationshipAudit = await personalizationAuditCount();
    const invalidRelationshipUpdate = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/relationship-types/${invalidRelationship.id}`,
      {
        body: {
          expectedUpdatedAt: invalidRelationship.updatedAt,
          name: "Ignored relationship name",
        },
        method: "PATCH",
      },
    );
    assert(
      invalidRelationshipUpdate.status === 400 &&
        (await listedEntry("relationship-types", invalidRelationship.id))
            ?.updatedAt === invalidRelationship.updatedAt &&
        await personalizationAuditCount() === invalidRelationshipAudit,
      "generic relationship name does not change version or audit",
    );

    const relationshipRenameSource = await createOption(
      "relationship-types",
      { forwardLabel: "Duplicate source", reverseLabel: "Source reverse" },
    );
    await createOption("relationship-types", {
      forwardLabel: "Duplicate target",
      reverseLabel: "Target reverse",
    });
    const relationshipRenameAudit = await personalizationAuditCount();
    const relationshipRenameCollision = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/relationship-types/${relationshipRenameSource.id}`,
      {
        body: {
          expectedUpdatedAt: relationshipRenameSource.updatedAt,
          forwardLabel: "DUPLICATE TARGET",
          reverseLabel: "TARGET REVERSE",
        },
        method: "PATCH",
      },
    );
    assert(
      relationshipRenameCollision.status === 409 &&
        (await listedEntry(
            "relationship-types",
            relationshipRenameSource.id,
          ))?.updatedAt === relationshipRenameSource.updatedAt &&
        await personalizationAuditCount() === relationshipRenameAudit,
      "directional pair duplicate preserves relationship type and audit",
    );

    const relationshipType = await createOption("relationship-types", {
      forwardLabel: "Mentor",
      reverseLabel: "Mentee",
      sortOrder: 4,
    });
    const firstRelationshipSave = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/relationship-types/${relationshipType.id}`,
      {
        body: {
          expectedUpdatedAt: relationshipType.updatedAt,
          forwardLabel: "Coach",
          reverseLabel: "Student",
          sortOrder: 5,
        },
        method: "PATCH",
      },
    );
    assert(firstRelationshipSave.status === 200, "directional labels update");
    const firstRelationshipEntry = (await firstRelationshipSave.json() as {
      readonly entry: { readonly updatedAt: string };
    }).entry;
    const secondRelationshipSave = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/relationship-types/${relationshipType.id}`,
      {
        body: {
          expectedUpdatedAt: firstRelationshipEntry.updatedAt,
          forwardLabel: "Coach",
          reverseLabel: "Student",
          sortOrder: 5,
        },
        method: "PATCH",
      },
    );
    const secondRelationshipEntry = (await secondRelationshipSave.json() as {
      readonly entry: {
        readonly forwardLabel: string;
        readonly reverseLabel: string;
        readonly updatedAt: string;
      };
    }).entry;
    assert(
      secondRelationshipSave.status === 200 &&
        secondRelationshipEntry.forwardLabel === "Coach" &&
        secondRelationshipEntry.reverseLabel === "Student",
      "repeated save does not expand or corrupt direction labels",
    );

    const gender = await createOption("gender-options", {
      name: "Custom gender",
    });
    const [genderDefaultBefore] = await sql<
      { readonly defaultGenderOptionId: string | null }[]
    >`select default_gender_option_id::text as "defaultGenderOptionId"
      from crm.workspace_settings where workspace_id = ${owner.workspaceId}::uuid`;
    const genderAuditBefore = await personalizationAuditCount();
    const falseGenderDefault = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/gender-options/${gender.id}`,
      {
        body: {
          expectedUpdatedAt: gender.updatedAt,
          isDefault: false,
        },
        method: "PATCH",
      },
    );
    const [genderDefaultAfter] = await sql<
      { readonly defaultGenderOptionId: string | null }[]
    >`select default_gender_option_id::text as "defaultGenderOptionId"
      from crm.workspace_settings where workspace_id = ${owner.workspaceId}::uuid`;
    assert(
      falseGenderDefault.status === 400 &&
        (await listedEntry("gender-options", gender.id))?.updatedAt ===
          gender.updatedAt &&
        genderDefaultAfter?.defaultGenderOptionId ===
          genderDefaultBefore?.defaultGenderOptionId &&
        await personalizationAuditCount() === genderAuditBefore,
      "false gender default changes no row, workspace default, or audit",
    );
    const contactType = await createOption("contact-method-types", {
      name: "Pager",
    });
    const contactTypeReplacement = await createOption("contact-method-types", {
      name: "Secure pager",
    });
    const contactLabel = await createOption("contact-labels", {
      name: "Emergency",
    });
    const activityType = await createOption("activity-types", { name: "Walk" });
    const lifeType = await createOption("life-event-types", {
      name: "Milestone",
    });
    const otherPersonId = crypto.randomUUID();
    await sql`insert into crm.people (id, workspace_id, given_name, gender_option_id)
      values (${otherPersonId}, ${owner.workspaceId}, 'Related', ${gender.id})`;
    const [method] = await sql<
      { readonly id: string }[]
    >`insert into crm.person_contact_methods
      (person_id, type_id, value, workspace_id) values (${personId}, ${contactType.id}, 'pager-value', (select scope.workspace_id from crm.people scope where scope.id = ${personId}::uuid))
      returning id::text`;
    assert(method, "contact method reference creates");
    await sql`insert into crm.person_contact_method_labels (contact_method_id, label_id, workspace_id)
      values (${method.id}, ${contactLabel.id}, (select scope.workspace_id from crm.person_contact_methods scope where scope.id = ${method.id}::uuid))`;
    const [activity] = await sql<
      { readonly id: string }[]
    >`insert into crm.activities
      (workspace_id, activity_type_id, summary, happened_at)
      values (${owner.workspaceId}, ${activityType.id}, 'Walked', now()) returning id::text`;
    assert(activity, "activity reference creates");
    await sql`insert into crm.life_events (workspace_id, person_id, life_event_type_id, name)
      values (${owner.workspaceId}, ${personId}, ${lifeType.id}, 'A milestone')`;
    await sql`insert into crm.relationships
      (workspace_id, from_person_id, to_person_id, relationship_type_id)
      values (${owner.workspaceId}, ${personId}, ${otherPersonId}, ${relationshipType.id})`;
    const [petCategory] = await sql<{ readonly id: string }[]>`
      insert into crm.pet_categories (name, is_common)
      values ('WORKSPACE-003 companion', true) returning id::text`;
    const [emotion] = await sql<{ readonly id: string }[]>`
      insert into crm.emotion_options (name) values ('WORKSPACE-003 joy') returning id::text`;
    assert(petCategory && emotion, "test global catalogs are explicit");
    await sql`insert into crm.pets (person_id, category_id, name, workspace_id)
      values (${personId}, ${petCategory.id}, 'Pet', ${owner.workspaceId})`;
    await sql`insert into crm.activity_emotions (activity_id, emotion_id,
      workspace_id) values (${activity.id}, ${emotion.id}, ${owner.workspaceId})`;
    const tenantPersonId = crypto.randomUUID();
    await sql`insert into crm.people (id, workspace_id, given_name)
      values (${tenantPersonId}, ${memberIdentity.workspaceId}, 'Other tenant')`;
    await sql`insert into crm.pets (person_id, category_id, name, workspace_id)
      values (${tenantPersonId}, ${petCategory.id}, 'Other pet',
        ${memberIdentity.workspaceId})`;

    for (
      const [section, id] of [
        ["gender-options", gender.id],
        ["contact-method-types", contactType.id],
        ["contact-labels", contactLabel.id],
        ["activity-types", activityType.id],
        ["life-event-types", lifeType.id],
        ["relationship-types", relationshipType.id],
        ["pet-categories", petCategory.id],
        ["emotion-options", emotion.id],
      ] as const
    ) {
      assert(
        await referenceCount(section, id) === 1,
        `${section} impact is accurate and workspace-scoped`,
      );
    }

    const primaryCollisionSource = await createOption(
      "contact-method-types",
      { name: "Primary collision source" },
    );
    const primaryCollisionTarget = await createOption(
      "contact-method-types",
      { name: "Primary collision target" },
    );
    const primaryCollisionPersonId = crypto.randomUUID();
    await sql`insert into crm.people (id, workspace_id, given_name)
      values (${primaryCollisionPersonId}, ${owner.workspaceId}, 'Primary collision')`;
    await sql`insert into crm.person_contact_methods
      (person_id, type_id, value, is_primary, workspace_id) values
      (${primaryCollisionPersonId}, ${primaryCollisionSource.id}, 'source', true, (select scope.workspace_id from crm.people scope where scope.id = ${primaryCollisionPersonId}::uuid)),
      (${primaryCollisionPersonId}, ${primaryCollisionTarget.id}, 'target', true, (select scope.workspace_id from crm.people scope where scope.id = ${primaryCollisionPersonId}::uuid))`;
    const [auditBeforePrimaryCollision] = await sql<
      { readonly count: number }[]
    >`select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const primaryCollision = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/contact-method-types/${primaryCollisionSource.id}?expectedUpdatedAt=${
        encodeURIComponent(primaryCollisionSource.updatedAt)
      }&replacementId=${primaryCollisionTarget.id}`,
      { method: "DELETE" },
    );
    const primaryCollisionProblem = await primaryCollision.json() as {
      readonly code?: string;
    };
    const primaryRowsAfterCollision = await sql<
      { readonly typeId: string }[]
    >`select type_id::text as "typeId" from crm.person_contact_methods
      where person_id = ${primaryCollisionPersonId} order by type_id`;
    const [primarySourceAfterCollision] = await sql<
      { readonly present: boolean }[]
    >`select exists(select 1 from crm.contact_method_types
      where id = ${primaryCollisionSource.id}
        and workspace_id = ${owner.workspaceId}) as present`;
    const [auditAfterPrimaryCollision] = await sql<
      { readonly count: number }[]
    >`select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    assert(
      primaryCollision.status === 409 &&
        primaryCollisionProblem.code ===
          "personalization_replacement_conflict" &&
        primaryRowsAfterCollision.length === 2 &&
        primaryRowsAfterCollision.some((row) =>
          row.typeId === primaryCollisionSource.id
        ) &&
        primaryRowsAfterCollision.some((row) =>
          row.typeId === primaryCollisionTarget.id
        ) && primarySourceAfterCollision?.present === true &&
        auditAfterPrimaryCollision?.count ===
          auditBeforePrimaryCollision?.count,
      "primary contact-method collision is an explicit zero-change conflict",
    );

    const renamedContact = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/contact-method-types/${contactType.id}`,
      {
        body: {
          expectedUpdatedAt: contactType.updatedAt,
          name: "Pager renamed",
        },
        method: "PATCH",
      },
    );
    assert(
      renamedContact.status === 200,
      "contact type rename establishes stale version",
    );
    const renamedContactEntry = (await renamedContact.json() as {
      readonly entry: { readonly updatedAt: string };
    }).entry;
    const [auditBeforeStaleReplacement] = await sql<
      { readonly count: number }[]
    >`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const staleReplacement = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/contact-method-types/${contactType.id}?expectedUpdatedAt=${
        encodeURIComponent(contactType.updatedAt)
      }&replacementId=${contactTypeReplacement.id}`,
      { method: "DELETE" },
    );
    const [methodAfterStale] = await sql<{ readonly typeId: string }[]>`
      select type_id::text as "typeId" from crm.person_contact_methods where id = ${method.id}`;
    const [sourceAfterStale] = await sql<{ readonly present: boolean }[]>`
      select exists(select 1 from crm.contact_method_types
        where id = ${contactType.id} and workspace_id = ${owner.workspaceId}) as present`;
    const [targetReferencesAfterStale] = await sql<
      { readonly count: number }[]
    >`
      select count(*)::int as count from crm.person_contact_methods pcm
      join crm.people p on p.id = pcm.person_id
      where p.workspace_id = ${owner.workspaceId}
        and pcm.type_id = ${contactTypeReplacement.id}`;
    const [auditAfterStaleReplacement] = await sql<
      { readonly count: number }[]
    >`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    assert(
      staleReplacement.status === 409 &&
        methodAfterStale?.typeId === contactType.id &&
        sourceAfterStale?.present === true &&
        targetReferencesAfterStale?.count === 0 &&
        auditAfterStaleReplacement?.count ===
          auditBeforeStaleReplacement?.count,
      "stale replacement changes no references, source, or governance audit",
    );

    const relationshipReplacement = await createOption("relationship-types", {
      forwardLabel: "Advisor",
      reverseLabel: "Advisee",
      sortOrder: 6,
    });
    await sql`insert into crm.relationships
      (workspace_id, from_person_id, to_person_id, relationship_type_id)
      values (${owner.workspaceId}, ${personId}, ${otherPersonId}, ${relationshipReplacement.id})`;
    const [auditBeforeRelationshipCollision] = await sql<
      { readonly count: number }[]
    >`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const relationshipCollision = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/relationship-types/${relationshipType.id}?expectedUpdatedAt=${
        encodeURIComponent(secondRelationshipEntry.updatedAt)
      }&replacementId=${relationshipReplacement.id}`,
      { method: "DELETE" },
    );
    const relationshipCollisionProblem = await relationshipCollision.json() as {
      readonly code?: string;
    };
    const relationshipRowsAfterCollision = await sql<
      { readonly typeId: string }[]
    >`
      select relationship_type_id::text as "typeId" from crm.relationships
      where workspace_id = ${owner.workspaceId}
        and from_person_id = ${personId} and to_person_id = ${otherPersonId}
      order by relationship_type_id`;
    const [relationshipSourceAfterCollision] = await sql<
      { readonly present: boolean }[]
    >`
      select exists(select 1 from crm.relationship_types
        where id = ${relationshipType.id} and workspace_id = ${owner.workspaceId}) as present`;
    const [auditAfterRelationshipCollision] = await sql<
      { readonly count: number }[]
    >`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    assert(
      relationshipCollision.status === 409 &&
        relationshipCollisionProblem.code ===
          "personalization_replacement_conflict" &&
        relationshipRowsAfterCollision.length === 2 &&
        relationshipRowsAfterCollision.some((row) =>
          row.typeId === relationshipType.id
        ) &&
        relationshipRowsAfterCollision.some((row) =>
          row.typeId === relationshipReplacement.id
        ) &&
        relationshipSourceAfterCollision?.present === true &&
        auditAfterRelationshipCollision?.count ===
          auditBeforeRelationshipCollision?.count,
      "relationship replacement collision is an explicit zero-change conflict",
    );

    const racingSource = await createOption("contact-method-types", {
      name: "Concurrent source",
    });
    const racingTarget = await createOption("contact-method-types", {
      name: "Concurrent target",
    });
    const [racingMethod] = await sql<{ readonly id: string }[]>`
      insert into crm.person_contact_methods (person_id, type_id, value, workspace_id)
      values (${personId}, ${racingSource.id}, 'concurrent-value', (select scope.workspace_id from crm.people scope where scope.id = ${personId}::uuid)) returning id::text`;
    assert(racingMethod, "concurrent reference creates");
    const [auditBeforeRace] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const [concurrentRename, concurrentReplacement] = await Promise.all([
      settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/contact-method-types/${racingSource.id}`,
        {
          body: {
            expectedUpdatedAt: racingSource.updatedAt,
            name: "Concurrent winner",
          },
          method: "PATCH",
        },
      ),
      settingsRequest(
        owner.cookie,
        `/api/v1/settings/personalization/contact-method-types/${racingSource.id}?expectedUpdatedAt=${
          encodeURIComponent(racingSource.updatedAt)
        }&replacementId=${racingTarget.id}`,
        { method: "DELETE" },
      ),
    ]);
    const [racingMethodAfter] = await sql<{ readonly typeId: string }[]>`
      select type_id::text as "typeId" from crm.person_contact_methods where id = ${racingMethod.id}`;
    const [racingSourceAfter] = await sql<{ readonly present: boolean }[]>`
      select exists(select 1 from crm.contact_method_types
        where id = ${racingSource.id} and workspace_id = ${owner.workspaceId}) as present`;
    const [auditAfterRace] = await sql<{ readonly count: number }[]>`
      select count(*)::int as count from crm.audit_events
      where workspace_id = ${owner.workspaceId}
        and action = 'workspace-personalization-updated'`;
    const renameWon = concurrentRename.status === 200;
    const replacementWon = concurrentReplacement.status === 200;
    assert(
      renameWon !== replacementWon &&
        (renameWon
          ? concurrentReplacement.status === 409 &&
            racingMethodAfter?.typeId === racingSource.id &&
            racingSourceAfter?.present === true
          : (concurrentRename.status === 404 ||
            concurrentRename.status === 409) &&
            racingMethodAfter?.typeId === racingTarget.id &&
            racingSourceAfter?.present === false) &&
        auditAfterRace?.count === (auditBeforeRace?.count ?? 0) + 1,
      "concurrent rename/replacement has one atomic winner and one governance audit",
    );

    const contactDelete = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/contact-method-types/${contactType.id}?expectedUpdatedAt=${
        encodeURIComponent(renamedContactEntry.updatedAt)
      }&replacementId=${contactTypeReplacement.id}`,
      { method: "DELETE" },
    );
    assert(
      contactDelete.status === 200,
      "RESTRICT contact type replaces before delete",
    );
    const [retainedMethod] = await sql<{ readonly typeId: string }[]>`
      select type_id::text as "typeId" from crm.person_contact_methods where id = ${method.id}`;
    assert(
      retainedMethod?.typeId === contactTypeReplacement.id,
      "contact history is retained",
    );

    const activityList = await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/activity-types",
    );
    const currentActivity = (await activityList.json() as {
      readonly entries: readonly {
        readonly id: string;
        readonly updatedAt: string;
      }[];
    }).entries.find((entry) => entry.id === activityType.id);
    assert(currentActivity, "activity option is listed");
    const disabledActivity = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/activity-types/${activityType.id}`,
      {
        body: { expectedUpdatedAt: currentActivity.updatedAt, isActive: false },
        method: "PATCH",
      },
    );
    const [retainedActivity] = await sql<{ readonly typeId: string }[]>`
      select activity_type_id::text as "typeId" from crm.activities where id = ${activity.id}`;
    assert(
      disabledActivity.status === 200 &&
        retainedActivity?.typeId === activityType.id,
      "disabling an in-use option retains historical data",
    );

    const globalList = await (await settingsRequest(
      owner.cookie,
      "/api/v1/settings/personalization/pet-categories",
    )).json() as {
      readonly capabilities: { readonly create: boolean };
      readonly entries: readonly { readonly readOnly: boolean }[];
      readonly readOnly: boolean;
    };
    assert(
      globalList.readOnly && !globalList.capabilities.create &&
        globalList.entries.every((entry) => entry.readOnly),
      "global pet categories explicitly declare read-only capabilities",
    );
  },
});

Deno.test({
  name:
    "[GAP-047] PostgreSQL profile sections resolve without rows and materialize on their first change",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register(
      "profile-sections-owner@example.test",
      "Profile sections circle",
    );
    const foreign = await register(
      "profile-sections-foreign@example.test",
      "Foreign sections circle",
    );
    const memberIdentity = await register(
      "profile-sections-member@example.test",
      "Profile sections member home",
    );
    await addMembership(memberIdentity, owner.workspaceId, "member");
    const memberCookie = (await signIn(
      "profile-sections-member@example.test",
      owner.workspaceId,
    )).headers.get("set-cookie")?.split(";")[0];
    assert(memberCookie, "member session created");
    type Entry = {
      readonly canDelete: boolean;
      readonly capabilities: { readonly delete: boolean };
      readonly id: string;
      readonly isActive: boolean;
      readonly name: string;
      readonly sortOrder: number;
      readonly updatedAt: string;
    };
    const list = async (fixture = owner) =>
      (await (await settingsRequest(
        fixture.cookie,
        "/api/v1/settings/personalization/profile-modules",
      )).json() as { readonly entries: readonly Entry[] }).entries;
    const rows = async (workspaceId: string) =>
      await sql<{
        readonly can_delete: boolean;
        readonly id: string;
        readonly is_active: boolean;
        readonly key: string;
      }[]>`select id::text, key, is_active, can_delete
        from crm.workspace_profile_modules
        where workspace_id = ${workspaceId} order by key`;
    const patch = (
      cookie: string,
      entry: Entry,
      body: Record<string, unknown>,
    ) =>
      settingsRequest(
        cookie,
        `/api/v1/settings/personalization/profile-modules/${entry.id}`,
        {
          body: { expectedUpdatedAt: entry.updatedAt, ...body },
          method: "PATCH",
          workspaceId: owner.workspaceId,
        },
      );

    const resolved = await list();
    assert(
      resolved.map((entry) => entry.name).join() === [
        "Contact methods",
        "Addresses",
        "Relationships",
        "First meeting",
        "Work",
        "Food preferences",
        "Pets",
        "Life events",
        "Notes",
        "Conversations",
        "Calls",
        "Activities",
        "Tasks",
      ].join(),
      "every switchable person section is listed, in workspace order",
    );
    assert(
      resolved.every((entry) =>
        entry.isActive && !entry.canDelete && !entry.capabilities.delete
      ),
      "a section without a row is visible and locked against deletion",
    );
    assert(
      (await rows(owner.workspaceId)).length === 0 &&
        JSON.stringify((await list()).map((entry) => entry.id)) ===
          JSON.stringify(resolved.map((entry) => entry.id)),
      "reading resolves the defaults without writing, under stable ids",
    );
    const work = resolved.find((entry) => entry.name === "Work")!;
    const foreignWork = (await list(foreign)).find((entry) =>
      entry.name === "Work"
    )!;
    assert(foreignWork.id !== work.id, "each workspace has its own ids");

    assert(
      (await patch(memberCookie, work, { isActive: false })).status === 403,
      "an ordinary member cannot hide a section",
    );
    const crossWorkspace = await settingsRequest(
      foreign.cookie,
      `/api/v1/settings/personalization/profile-modules/${work.id}`,
      {
        body: { expectedUpdatedAt: work.updatedAt, isActive: false },
        method: "PATCH",
      },
    );
    assert(
      crossWorkspace.status === 404 &&
        (await rows(owner.workspaceId)).length === 0 &&
        (await rows(foreign.workspaceId)).length === 0,
      "another workspace cannot hide this workspace's section",
    );

    for (const name of ["Work", " addresses ", "Life-events"]) {
      const clash = await settingsRequest(
        owner.cookie,
        "/api/v1/settings/personalization/profile-modules",
        { body: { name }, method: "POST" },
      );
      assert(
        clash.status === 409 && (await rows(owner.workspaceId)).length === 0,
        `${name} clashes with a default section and creates no row`,
      );
    }

    const hidden = await patch(owner.cookie, work, { isActive: false });
    assert(hidden.status === 200, "the owner hides a section");
    const [created] = await sql<{ readonly recent: boolean }[]>`
      select created_at > now() - interval '1 hour' as recent
      from crm.workspace_profile_modules where id = ${work.id}`;
    assert(
      created?.recent === true,
      "a materialized default records when it was written",
    );
    const stored = await rows(owner.workspaceId);
    assert(
      stored.length === 1 && stored[0]?.key === "work" &&
        stored[0].id === work.id && !stored[0].is_active &&
        !stored[0].can_delete,
      "the first change materializes the section's row under its listed id",
    );
    assert(
      (await patch(owner.cookie, work, { isActive: true })).status === 409,
      "a change composed against the unsaved default is stale now",
    );
    const person = crypto.randomUUID();
    await sql`insert into crm.people (id, workspace_id, given_name)
      values (${person}, ${owner.workspaceId}, 'Hidden work')`;
    const profile = async () =>
      (await (await settingsRequest(
        owner.cookie,
        `/api/v1/people/${person}`,
      )).json() as {
        readonly person: {
          readonly profileSections: readonly {
            readonly id: string;
            readonly status: string;
          }[];
        };
      }).person.profileSections;
    assert(
      (await profile()).find((section) => section.id === "work")?.status ===
        "hidden",
      "the person workspace hides the section",
    );

    const notes = resolved.find((entry) => entry.name === "Notes")!;
    assert(
      (await patch(owner.cookie, notes, { sortOrder: 0 })).status === 200,
      "a section is reordered",
    );
    const reordered = await list();
    assert(
      reordered[0]?.id === notes.id && reordered.length === resolved.length,
      "the reordered section leads the list and nothing is duplicated",
    );
    const refused = await settingsRequest(
      owner.cookie,
      `/api/v1/settings/personalization/profile-modules/${work.id}`,
      {
        body: {
          expectedUpdatedAt: reordered.find((entry) => entry.id === work.id)!
            .updatedAt,
        },
        method: "DELETE",
      },
    );
    assert(
      refused.status !== 200 && (await rows(owner.workspaceId)).length === 2,
      "a core section cannot be deleted",
    );
    const shown = await patch(
      owner.cookie,
      reordered.find((entry) => entry.id === work.id)!,
      { isActive: true },
    );
    assert(
      shown.status === 200 &&
        (await profile()).find((section) => section.id === "work")?.status ===
          "ready",
      "turning the section back on shows it again",
    );
  },
});

Deno.test({
  name:
    "WORKSPACE-003 a relationship type that reads like another can be moved, turned off, and renamed, but not to words that are taken",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const owner = await register(
      `relationship-twin-${crypto.randomUUID()}@example.test`,
      "Twin relationship types",
    );
    const path = "/api/v1/settings/personalization/relationship-types";
    // Beside the default "friend", as an import could store it.
    const [twin] = await sql<{ readonly id: string }[]>`
      insert into crm.relationship_types (
        workspace_id, forward_label, reverse_label
      ) values (${owner.workspaceId}, 'Friend', 'friend') returning id::text
    `;
    const change = async (body: Readonly<Record<string, unknown>>) => {
      const { entries } = await (await settingsRequest(owner.cookie, path))
        .json() as {
          readonly entries: readonly {
            readonly id: string;
            readonly updatedAt: string;
          }[];
        };
      const expectedUpdatedAt = entries.find((entry) => entry.id === twin!.id)
        ?.updatedAt;
      const response = await settingsRequest(
        owner.cookie,
        `${path}/${twin!.id}`,
        { body: { ...body, expectedUpdatedAt }, method: "PATCH" },
      );
      return response.status;
    };
    const named = (label: string) => ({
      forwardLabel: label,
      reverseLabel: label,
    });
    assertEquals(await change({ sortOrder: 3 }), 200, "moved");
    assertEquals(
      await change({
        forwardLabel: "Friend",
        isActive: false,
        reverseLabel: "friend",
      }),
      200,
      "turned off, with its own words sent along",
    );
    assertEquals(await change(named("pen friend")), 200, "renamed");
    assertEquals(await change(named("Friend")), 409, "renamed to taken words");
  },
});

Deno.test({
  name: "APP-002E PostgreSQL resources close",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await sql.end();
    await configured.close();
  },
});
