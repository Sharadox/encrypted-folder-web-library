import { sql, type Kysely } from "kysely";
import { migrate } from "@sharadox/database-web-library/migration";
import { checkIdentifier } from "@sharadox/database-web-library/identifier";
import {
  createFolderMigrations,
  FOLDER_MIGRATION_TABLE,
} from "@sharadox/encrypted-folder-web-library/folder-migration";
import type { FolderMigrationOptions } from "@sharadox/encrypted-folder-web-library/folder-migration/type";

/**
 * Brings the folders' tables up to date in a product's schema (made when missing): forward only, in one transaction
 * behind a lock, refusing an edited or removed migration (checksummed), recorded in `<schema>.folder_migration`. It
 * runs on one connection with the schema first in its search path, then puts that connection's search path back.
 * Returns the names it applied. Run it as a deploy step, before the new code serves anyone.
 *
 * @example
 * await migrateFolder(database, { schema: "calendar" }); // ["0001-folder", "0002-orphan-delete"], or [] when up to date
 */
export async function migrateFolder<Schema>(
  database: Kysely<Schema>,
  options: FolderMigrationOptions,
): Promise<string[]> {
  const schema = checkIdentifier(options.schema, "schema");
  return database.connection().execute(async (connection) => {
    const { rows } = await sql<{ path: string }>`select current_setting('search_path') as path`.execute(connection);
    try {
      await sql`create schema if not exists ${sql.id(schema)}`.execute(connection);
      await sql`select set_config('search_path', ${`${schema}, public`}, false)`.execute(connection);
      return await migrate(connection, createFolderMigrations(options), { table: FOLDER_MIGRATION_TABLE });
    } finally {
      await sql`select set_config('search_path', ${rows[0]!.path}, false)`.execute(connection);
    }
  });
}
