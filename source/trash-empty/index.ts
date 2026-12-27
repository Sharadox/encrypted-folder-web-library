import type { Kysely } from "kysely";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";

/**
 * How many days an item stays in the trash.
 *
 * @example
 * `Deleted items are kept ${TRASH_DAYS} days.`;
 */
export const TRASH_DAYS = 30;

/**
 * Deletes, with their versions, the items in the trash for `TRASH_DAYS` days or more (counted from `now`); answers
 * how many. Run it from a daily job of the product.
 *
 * @example
 * const deleted = await emptyTrash(database);
 */
export async function emptyTrash(
  database: Kysely<FolderDatabase>,
  { now = Date.now() }: { now?: number } = {},
): Promise<number> {
  const before = new Date(now - TRASH_DAYS * 24 * 60 * 60 * 1000);
  const rows = await database
    .deleteFrom("item")
    .where("id", "in", (expression) =>
      expression.selectFrom("item_deleted").select("item_id").where("created_at", "<=", before),
    )
    .returning("id")
    .execute();
  return rows.length;
}
