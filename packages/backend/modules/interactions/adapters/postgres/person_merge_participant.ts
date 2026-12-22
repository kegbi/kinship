import { sql } from "kysely";
import { recordedContactByPerson } from "../../../../platform/postgres/last_contact.ts";
import {
  countPersonReferences,
  type PersonReferenceSite,
  referenceName,
  relinkPersonReferences,
} from "../../../../platform/postgres/person_references.ts";
import { databaseFromSession } from "../../../../platform/postgres/session.ts";
import { instantColumn } from "../../../../platform/postgres/timestamps.ts";
import type { PersonMergeParticipant } from "../../../people/public.ts";
import type { InteractionRecordedPublisher } from "../../ports/interaction_repository.ts";

const PARTICIPANTS: PersonReferenceSite = {
  column: "person_id",
  table: "crm.activity_participants",
};

const RECORDS: readonly PersonReferenceSite[] = [
  {
    column: "person_id",
    table: "crm.calls",
    touches: true,
    workspaceScoped: true,
  },
  {
    column: "person_id",
    table: "crm.conversation_threads",
    touches: true,
    workspaceScoped: true,
  },
  {
    column: "person_id",
    table: "crm.notes",
    touches: true,
    workspaceScoped: true,
  },
];

/**
 * The interactions side of a person merge (GAP-049). The duplicate's notes,
 * calls, and conversations become the primary's. An activity is keyed by its
 * participants, so an activity both people took part in keeps the primary's
 * participation and drops the duplicate's; every other participation moves.
 *
 * The primary may now have been in contact later than either was alone, so the
 * newest contact is published as recording it would publish it, and moves the
 * stay-in-touch cadence. It names both people, because planning has yet to
 * settle whose cadence stays.
 */
export class PostgresInteractionPersonMergeParticipant
  implements PersonMergeParticipant {
  readonly module = "interactions";
  readonly references = [PARTICIPANTS, ...RECORDS].map(referenceName);

  constructor(private readonly publisher: InteractionRecordedPublisher) {}

  countReferences(
    command: Parameters<PersonMergeParticipant["countReferences"]>[0],
  ) {
    return countPersonReferences([PARTICIPANTS, ...RECORDS], command);
  }

  async relinkPerson(
    command: Parameters<PersonMergeParticipant["relinkPerson"]>[0],
  ) {
    const database = databaseFromSession(command.transaction);
    const dropped = await sql<{ readonly dropped: number }>`
      delete from crm.activity_participants duplicate
      where duplicate.person_id = ${command.duplicateId}::uuid
        and exists (
          select 1 from crm.activity_participants primary_row
          where primary_row.activity_id = duplicate.activity_id
            and primary_row.person_id = ${command.primaryId}::uuid
        )
      returning 1 as dropped
    `.execute(database);
    const relinked = {
      ...(await relinkPersonReferences([PARTICIPANTS], command)),
      ...(await relinkPersonReferences(RECORDS, command)),
    };
    const { memberId, primaryId, transaction, workspaceId } = command;
    const newest = await sql<{ readonly contacted_at: string }>`
      select ${instantColumn("newest.contacted_at")} as contacted_at
      from ${recordedContactByPerson(workspaceId, [primaryId])} newest
    `.execute(database);
    if (newest.rows[0]) {
      await this.publisher.interactionRecorded({
        happenedAt: newest.rows[0].contacted_at,
        memberId,
        personIds: [primaryId, command.duplicateId],
        transaction,
        workspaceId,
      });
    }
    return {
      relinked,
      removed: { [referenceName(PARTICIPANTS)]: dropped.rows.length },
    };
  }
}
