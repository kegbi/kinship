/**
 * A person's avatar as a read model selects it (GAP-045), stated once: the
 * stored colour, and the image's file only while it may be drawn, so a
 * quarantined, missing, or removed image is never offered.
 *
 * `crm.person_avatars` belongs to `people` and `crm.files` to `files`: a read
 * model that uses this file declares both among its sources in
 * `docs/architecture/module-boundaries.yaml`, since the architecture check
 * reads the read model's own adapters and not this file.
 */

import { type Kysely, sql } from "kysely";
import type { ApplicationDatabase } from "./database.ts";
import { pickDefined } from "./rows.ts";

/** The columns `personAvatarColumns` selects. */
export interface PersonAvatarColumns {
  readonly avatar_background_color: string | null;
  readonly avatar_file_id: string | null;
}

/** Joins the avatar and its drawable image to a `crm.people person`. */
export const personAvatarJoin = sql`
  left join crm.person_avatars avatar on avatar.person_id = person.id
  left join crm.files avatar_file on avatar_file.id = avatar.file_id
    and avatar_file.workspace_id = person.workspace_id
    and avatar_file.status = 'available'
    and avatar_file.deleted_at is null
`;

export const personAvatarColumns = sql`
  avatar.background_color as avatar_background_color,
  case when avatar.source = 'file' then avatar_file.id::text end
    as avatar_file_id
`;

/** The avatar record people's `avatarDescriptor` draws from. */
export function personAvatarRecord(row: PersonAvatarColumns): {
  readonly backgroundColor?: string;
  readonly fileId?: string;
} {
  return pickDefined({
    backgroundColor: row.avatar_background_color,
    fileId: row.avatar_file_id,
  });
}

/**
 * The avatar record of each of `personIds` the workspace has, by person
 * identifier: for a list already cut to what it shows. `database` is the
 * caller's workspace-scoped transaction.
 */
export async function personAvatarsOf(
  database: Kysely<ApplicationDatabase>,
  workspaceId: string,
  personIds: readonly string[],
): Promise<ReadonlyMap<string, ReturnType<typeof personAvatarRecord>>> {
  if (personIds.length === 0) return new Map();
  const found = await sql<PersonAvatarColumns & { readonly id: string }>`
    select person.id::text, ${personAvatarColumns}
    from crm.people person
    ${personAvatarJoin}
    where person.workspace_id = ${workspaceId}::uuid
      and person.id = any(${personIds}::uuid[])
  `.execute(database);
  return new Map(found.rows.map((row) => [row.id, personAvatarRecord(row)]));
}
