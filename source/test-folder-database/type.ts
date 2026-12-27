import type { MemoryDatabase } from "@sharadox/database-web-library/memory-database/type";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";

/** A migrated folders' database in memory, with stand-ins for the account system's tables. */
export interface TestFolderDatabase extends MemoryDatabase<FolderDatabase> {
  /** The schema the tables are in. */
  schema: string;
  /** Adds a row to the stand-in `account.account`, returning its id. */
  createAccount: () => Promise<string>;
  /** Adds a row to the stand-in `account.access`, returning its id. */
  createAccess: () => Promise<string>;
  /** Adds a row to the stand-in `account.application_account` (whoever acts, for the audit columns). */
  createActor: () => Promise<string>;
  /** Deletes a stand-in account (its memberships and the folders it owns go with it). */
  deleteAccount: (accountId: string) => Promise<void>;
  /** Deletes a stand-in Access (its memberships go with it). */
  deleteAccess: (accessId: string) => Promise<void>;
}
