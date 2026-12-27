import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createFolderMigrations,
  FOLDER_MIGRATION_TABLE,
  FOLDER_TABLES,
} from "@sharadox/encrypted-folder-web-library/folder-migration";
import { createTestFolderDatabase } from "@sharadox/encrypted-folder-web-library/test-folder-database";
import type { TestFolderDatabase } from "@sharadox/encrypted-folder-web-library/test-folder-database/type";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";

let memory: TestFolderDatabase;
beforeAll(async () => {
  memory = await createTestFolderDatabase();
});
afterAll(() => memory.close());

type Work = (transaction: Kysely<FolderDatabase>) => Promise<unknown>;
const inTransaction = (work: Work) => memory.database.transaction().execute(work);
const FOLDER = (end: string) => `0190a1b2-0000-7000-8000-${end.padStart(12, "0")}`;
let next = 0;
const fresh = () => FOLDER(String((next += 1)));

/** A folder owned by a new account, with that account as its one member; answers the ids. */
async function folder(): Promise<{ folderId: string; accountId: string; memberId: string }> {
  const accountId = await memory.createAccount();
  const folderId = fresh();
  const memberId = (await inTransaction(async (transaction) => {
    await transaction
      .insertInto("folder")
      .values({ id: folderId, metadata_ciphertext: "c", metadata_signature: "s", metadata_signing_public_key: "k" })
      .execute();
    await transaction.insertInto("folder_owner").values({ folder_id: folderId, account_id: accountId }).execute();
    const { id } = await transaction
      .insertInto("folder_member")
      .values({ folder_id: folderId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("folder_member_account")
      .values({ folder_member_id: id, account_id: accountId })
      .execute();
    return id;
  })) as string;
  return { folderId, accountId, memberId };
}

test("names the migration table, the one migration, and refuses names that aren't plain", () => {
  expect(FOLDER_MIGRATION_TABLE).toBe("folder_migration");
  expect(createFolderMigrations({ schema: "calendar" }).map(({ name }) => name)).toEqual(["0001-folder"]);
  expect(createFolderMigrations({ schema: "credentials" })[0]!.sql).toContain("set search_path = credentials");
  expect(() => createFolderMigrations({ schema: "calendar; drop" })).toThrow();
  expect(() => createFolderMigrations({ schema: "calendar", accountTable: "account.account; drop" })).toThrow();
  expect(() => createFolderMigrations({ schema: "calendar", accessTable: "account access" })).toThrow();
});

test("lists every table it makes", async () => {
  const { rows } = await sql<{ table_name: string }>`select table_name from information_schema.tables
    where table_schema = 'calendar' and table_name <> ${FOLDER_MIGRATION_TABLE}`.execute(memory.database);
  expect(rows.map(({ table_name }) => table_name).sort()).toEqual([...FOLDER_TABLES].sort());
});

test("ids are UUIDv7", async () => {
  await expect(
    inTransaction((transaction) =>
      transaction
        .insertInto("folder")
        .values({
          id: "0190a1b2-0000-4000-8000-000000000001",
          metadata_ciphertext: "c",
          metadata_signature: "s",
          metadata_signing_public_key: "k",
        })
        .execute(),
    ),
  ).rejects.toThrow("folder_id_check");
});

test("a folder has exactly one owner, and a member exactly one type, checked at commit", async () => {
  await expect(
    inTransaction((transaction) =>
      transaction
        .insertInto("folder")
        .values({ id: fresh(), metadata_ciphertext: "c", metadata_signature: "s", metadata_signing_public_key: "k" })
        .execute(),
    ),
  ).rejects.toThrow("folder has 0 type rows (exactly-one)");
  const { folderId, memberId } = await folder();
  await expect(
    inTransaction((transaction) => transaction.insertInto("folder_member").values({ folder_id: folderId }).execute()),
  ).rejects.toThrow("folder_member has 0 type rows (exactly-one)");
  const accessId = await memory.createAccess();
  await expect(
    inTransaction((transaction) =>
      transaction
        .insertInto("folder_member_access")
        .values({ folder_member_id: memberId, access_id: accessId })
        .execute(),
    ),
  ).rejects.toThrow("folder_member has 2 type rows (exactly-one)");
  // A type switches inside one transaction.
  await inTransaction(async (transaction) => {
    await transaction.deleteFrom("folder_member_account").where("folder_member_id", "=", memberId).execute();
    await transaction
      .insertInto("folder_member_access")
      .values({ folder_member_id: memberId, access_id: accessId })
      .execute();
  });
});

test("a deleted account takes its memberships and the folders it owns; a deleted Access its memberships", async () => {
  const owned = await folder();
  const shared = await folder();
  const accessId = await memory.createAccess();
  const added = (await inTransaction(async (transaction) => {
    const account = await transaction
      .insertInto("folder_member")
      .values({ folder_id: shared.folderId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("folder_member_account")
      .values({ folder_member_id: account.id, account_id: owned.accountId })
      .execute();
    const access = await transaction
      .insertInto("folder_member")
      .values({ folder_id: shared.folderId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("folder_member_access")
      .values({ folder_member_id: access.id, access_id: accessId })
      .execute();
    return [account.id, access.id];
  })) as string[];
  await memory.deleteAccount(owned.accountId);
  expect(await memory.database.selectFrom("folder").select("id").where("id", "=", owned.folderId).execute()).toEqual(
    [],
  );
  expect(await memory.database.selectFrom("folder_member").select("id").where("id", "in", added).execute()).toEqual([
    { id: added[1] },
  ]);
  await memory.deleteAccess(accessId);
  expect(await memory.database.selectFrom("folder_member").select("id").where("id", "in", added).execute()).toEqual([]);
  expect(
    await memory.database.selectFrom("folder").select("id").where("id", "=", shared.folderId).execute(),
  ).toHaveLength(1);
});

test("generations start at 1 and come once per folder; a member has one wrap per generation", async () => {
  const { folderId, memberId } = await folder();
  await expect(
    inTransaction((transaction) =>
      transaction.insertInto("folder_key").values({ folder_id: folderId, generation: 0 }).execute(),
    ),
  ).rejects.toThrow("folder_key_generation_check");
  const { id } = await memory.database
    .insertInto("folder_key")
    .values({ folder_id: folderId, generation: 1 })
    .returning("id")
    .executeTakeFirstOrThrow();
  await expect(
    memory.database.insertInto("folder_key").values({ folder_id: folderId, generation: 1 }).execute(),
  ).rejects.toThrow("folder_key_generation_key");
  const wrap = {
    folder_key_id: id,
    folder_member_id: memberId,
    wrapped_key: "w",
    signature: "s",
    signing_public_key: "k",
  };
  await memory.database.insertInto("folder_key_wrap").values(wrap).execute();
  await expect(memory.database.insertInto("folder_key_wrap").values(wrap).execute()).rejects.toThrow(
    "folder_key_wrap_member_key",
  );
});

test("an item's versions are numbered from 1, once each, and the audit columns name who acted", async () => {
  const { folderId } = await folder();
  const { id: keyId } = await memory.database
    .insertInto("folder_key")
    .values({ folder_id: folderId, generation: 1 })
    .returning("id")
    .executeTakeFirstOrThrow();
  const itemId = fresh();
  const actor = await memory.createActor();
  await inTransaction(async (transaction) => {
    await sql`select set_config('calendar.actor', ${actor}, true)`.execute(transaction);
    await transaction.insertInto("item").values({ id: itemId, folder_id: folderId }).execute();
  });
  const version = {
    item_id: itemId,
    folder_key_id: keyId,
    number: 1,
    wrapped_key: "w",
    content_ciphertext: "c",
    signature: "s",
    signing_public_key: "k",
  };
  await memory.database.insertInto("item_version").values(version).execute();
  await expect(memory.database.insertInto("item_version").values(version).execute()).rejects.toThrow(
    "item_version_number_key",
  );
  await expect(
    memory.database
      .insertInto("item_version")
      .values({ ...version, number: 0 })
      .execute(),
  ).rejects.toThrow("item_version_number_check");
  const row = await memory.database
    .selectFrom("item")
    .select(["created_by", "last_updated_at"])
    .where("id", "=", itemId)
    .executeTakeFirstOrThrow();
  expect(row).toEqual({ created_by: actor, last_updated_at: null });
});
