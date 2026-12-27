import type { Kysely } from "kysely";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";

/** What a product's daily maintenance route works on. */
export interface MaintenanceAnswerOptions<Extra extends object = object> {
  /** The product's folder tables. */
  database: Kysely<FolderDatabase>;
  /** The environment's `CRON_SECRET`: with none set (or empty), every call is refused. */
  secret: string | undefined;
  /** The product's own work, run after the trash is emptied, with the same database; its result is answered as `extra`. */
  extra?: (database: Kysely<FolderDatabase>) => Promise<Extra> | Extra;
  /** Empties the trash, answering how many items went (`emptyTrash` by default; tests pass their own). */
  empty?: (database: Kysely<FolderDatabase>) => Promise<number>;
}
