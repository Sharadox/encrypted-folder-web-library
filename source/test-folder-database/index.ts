import { sql } from "kysely";
import { createMemoryDatabase } from "@sharadox/database-web-library/memory-database";
import { migrateFolder } from "@sharadox/encrypted-folder-web-library/folder-migrate";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import type { TestFolderDatabase } from "@sharadox/encrypted-folder-web-library/test-folder-database/type";

type Table = "account" | "access" | "application_account";

/**
 * A Postgres in memory (PGlite) with the folders' tables migrated into `schema` (`calendar` unless told), the
 * connection looking there first, and stand-ins for the account system's `account.account`, `account.access` and
 * `account.application_account` (an id each): for this library's tests, and for a product's tests of its folders
 * without the account system.
 *
 * @example
 * const memory = await createTestFolderDatabase({ schema: "credentials" });
 * const accountId = await memory.createAccount();
 * await memory.close();
 */
export async function createTestFolderDatabase({
  schema = "calendar",
}: { schema?: string } = {}): Promise<TestFolderDatabase> {
  const memory = await createMemoryDatabase<FolderDatabase>();
  const { database } = memory;
  await sql`create schema account;
    create table account.account (id uuid primary key default uuidv7());
    create table account.access (id uuid primary key default uuidv7());
    create table account.account_key (account_id uuid not null references account.account (id) on delete cascade,
      generation integer not null, encryption_public_key text not null, signing_public_key text not null);
    create table account.access_key (access_id uuid not null unique references account.access (id) on delete cascade,
      encryption_public_key text not null, signing_public_key text not null);
    create table account.application_account (id uuid primary key default uuidv7())`.execute(database);
  await migrateFolder(database, { schema });
  await sql`select set_config('search_path', ${`${schema}, public`}, false)`.execute(database);
  const insert = async (table: Table) => {
    const { rows } = await sql<{
      id: string;
    }>`insert into ${sql.table(`account.${table}`)} default values returning id`.execute(database);
    return rows[0]!.id;
  };
  const remove = async (table: Table, id: string) => {
    await sql`delete from ${sql.table(`account.${table}`)} where id = ${id}`.execute(database);
  };
  return {
    ...memory,
    schema,
    createAccount: () => insert("account"),
    createAccess: () => insert("access"),
    createActor: () => insert("application_account"),
    deleteAccount: (accountId) => remove("account", accountId),
    deleteAccess: (accessId) => remove("access", accessId),
  };
}
