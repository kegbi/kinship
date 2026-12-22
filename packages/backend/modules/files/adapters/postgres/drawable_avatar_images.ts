import { sql } from "kysely";
import { databaseFromSession } from "../../../../platform/postgres/session.ts";
import type { DrawableAvatarImages } from "../../../people/public.ts";

/**
 * Which stored images people may draw: the workspace's own, while the file
 * check left them available and nothing removed them. It is the rule the read
 * models join by in `platform/postgres/person_avatar.ts`, answered as a port
 * because `people` owns the avatar and not the file.
 */
export class PostgresDrawableAvatarImages implements DrawableAvatarImages {
  async drawable(
    command: Parameters<DrawableAvatarImages["drawable"]>[0],
  ): Promise<ReadonlySet<string>> {
    if (command.fileIds.length === 0) return new Set();
    const found = await sql<{ readonly id: string }>`
      select stored.id::text
      from crm.files stored
      where stored.workspace_id = ${command.workspaceId}::uuid
        and stored.id = any(${command.fileIds}::uuid[])
        and stored.status = 'available'
        and stored.deleted_at is null
    `.execute(databaseFromSession(command.transaction));
    return new Set(found.rows.map((row) => row.id));
  }
}
