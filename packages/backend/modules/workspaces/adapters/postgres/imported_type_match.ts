import { type Kysely, sql } from "kysely";
import type { ApplicationDatabase } from "../../../../platform/postgres/database.ts";

/** Where the matched lists are kept, and the key a nameless type goes by. */
const TABLES = {
  activity_type: { key: "translation_key", table: "crm.activity_types" },
  life_event_type: { key: "seed_key", table: "crm.life_event_types" },
} as const;

/**
 * The entry a workspace already lists under an imported type's name, so that
 * an import adds no second one beside it.
 *
 * Names are compared as they are shown: a type without a name goes by its
 * key, and neither case nor a key's underscores tell two apart. An entry filed
 * under another category is a different one. An entry that was turned off is
 * reused too, and stays off.
 */
export async function findListedType(
  database: Kysely<ApplicationDatabase>,
  imported: {
    readonly categoryId?: string | undefined;
    readonly key?: unknown;
    readonly kind: keyof typeof TABLES;
    readonly name?: unknown;
    readonly workspaceId: string;
  },
): Promise<string | undefined> {
  const shown = imported.name || imported.key;
  if (typeof shown !== "string") return undefined;
  const { key, table } = TABLES[imported.kind];
  const listed = await sql<{ readonly id: string }>`
    select id::text from ${sql.table(table)}
    where workspace_id = ${imported.workspaceId}::uuid
      and (category_id is null or category_id = ${
    imported.categoryId ?? null
  }::uuid)
      and lower(replace(coalesce(nullif(name, ''), ${sql.ref(key)}), '_', ' '))
        = lower(replace(${shown}::text, '_', ' '))
    order by is_archived, category_id nulls last, sort_order, id limit 1
  `.execute(database);
  return listed.rows[0]?.id;
}
