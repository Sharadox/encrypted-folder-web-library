/** Where encrypted-folder-web-library's tables go, and what they reference outside it. */
export interface FolderMigrationOptions {
  /** The product's schema (`calendar`, `credentials`): the tables, their functions and the actor setting live there. */
  schema: string;
  /** The accounts' table, which owners and account members reference (`account.account` by default). */
  accountTable?: string;
  /** The Access table, which artificial-intelligence members reference (`account.access` by default). */
  accessTable?: string;
  /** The table of whoever acts, which the audit columns reference (`account.application_account` by default). */
  actorTable?: string;
  /** The accounts' public keys (`account.account_key` by default: account_id, generation, both public keys). */
  accountKeyTable?: string;
  /** The Accesses' public keys (`account.access_key` by default: access_id and both public keys). */
  accessKeyTable?: string;
}
