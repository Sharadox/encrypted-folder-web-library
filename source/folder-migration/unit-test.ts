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
import { migrateFolder } from "@sharadox/encrypted-folder-web-library/folder-migrate";
import { createTestServer } from "@sharadox/account-web-library/test-server";
import { createTestAccount } from "@sharadox/account-web-library/test-account";
import { createTestApplication, joinTestApplication } from "@sharadox/account-web-library/test-application";
import { signInByEmail } from "@sharadox/account-web-library/test-authentication";
import { asActor } from "@sharadox/account-web-library/actor";
import { deleteAccount } from "@sharadox/account-web-library/account-delete";
import { deleteAccess } from "@sharadox/account-web-library/access-delete";
import { resetAccountSystem } from "@sharadox/account-web-library/account-system-reset";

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

test("names the migration table, the migrations, and refuses names that aren't plain", () => {
  expect(FOLDER_MIGRATION_TABLE).toBe("folder_migration");
  expect(createFolderMigrations({ schema: "calendar" }).map(({ name }) => name)).toEqual([
    "0001-folder",
    "0002-orphan-delete",
    "0003-folder-default",
    "0004-member-delete-rotation",
    "0005-member-delete-actor",
    "0006-member-delete-anonymous",
  ]);
  expect(createFolderMigrations({ schema: "credentials" })[0]!.sql).toContain("set search_path = credentials");
  expect(() => createFolderMigrations({ schema: "calendar; drop" })).toThrow();
  expect(() => createFolderMigrations({ schema: "calendar", accountTable: "account.account; drop" })).toThrow();
  expect(() => createFolderMigrations({ schema: "calendar", accessTable: "account access" })).toThrow();
});

test("lists every table it makes", async () => {
  const { rows } = await sql<{ table_name: string }>`select table_name from information_schema.tables
    where table_schema = 'calendar' and table_name <> ${FOLDER_MIGRATION_TABLE}`.execute(memory.database);
  expect(rows.map(({ table_name }) => table_name).sort()).toEqual([...FOLDER_TABLES].sort());
  expect(FOLDER_TABLES).toContain("folder_default");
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

test("an account deleted in a transaction that first touched its owner and member rows still commits (the reset)", async () => {
  const actor = await memory.createActor();
  const ownerId = await memory.createAccount();
  const memberAccountId = await memory.createAccount();
  const owned = fresh();
  const shared = (await folder()).folderId;
  const memberId = (await inTransaction(async (transaction) => {
    await sql`select set_config('calendar.actor', ${actor}, true)`.execute(transaction);
    await transaction
      .insertInto("folder")
      .values({ id: owned, metadata_ciphertext: "c", metadata_signature: "s", metadata_signing_public_key: "k" })
      .execute();
    await transaction.insertInto("folder_owner").values({ folder_id: owned, account_id: ownerId }).execute();
    const { id } = await transaction
      .insertInto("folder_member")
      .values({ folder_id: shared })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("folder_member_account")
      .values({ folder_member_id: id, account_id: memberAccountId })
      .execute();
    return id;
  })) as string;
  // The account system's reset empties its tables in one transaction: the actor goes first (its rows' created_by
  // set to null, an update of the owner and member rows), then the accounts.
  await inTransaction(async (transaction) => {
    await sql`delete from account.application_account where id = ${actor}`.execute(transaction);
    await sql`delete from account.account where id in (${ownerId}, ${memberAccountId})`.execute(transaction);
  });
  expect(await memory.database.selectFrom("folder").select("id").where("id", "=", owned).execute()).toEqual([]);
  expect(await memory.database.selectFrom("folder_member").select("id").where("id", "=", memberId).execute()).toEqual(
    [],
  );
  expect(await memory.database.selectFrom("folder").select("id").where("id", "=", shared).execute()).toHaveLength(1);
});

test("a deleted owner's account takes its folders' keys, wraps, items, versions and members; a member's only its own", async () => {
  const owned = await folder();
  const memberAccountId = await memory.createAccount();
  const ids = (await inTransaction(async (transaction) => {
    const { id: keyId } = await transaction
      .insertInto("folder_key")
      .values({ folder_id: owned.folderId, generation: 1 })
      .returning("id")
      .executeTakeFirstOrThrow();
    const { id: memberId } = await transaction
      .insertInto("folder_member")
      .values({ folder_id: owned.folderId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("folder_member_account")
      .values({ folder_member_id: memberId, account_id: memberAccountId })
      .execute();
    await transaction.insertInto("folder_member_write").values({ folder_member_id: memberId }).execute();
    const wrap = { folder_key_id: keyId, wrapped_key: "w", signature: "s", signing_public_key: "k" };
    await transaction
      .insertInto("folder_key_wrap")
      .values([
        { ...wrap, folder_member_id: owned.memberId },
        { ...wrap, folder_member_id: memberId },
      ])
      .execute();
    const itemId = fresh();
    await transaction.insertInto("item").values({ id: itemId, folder_id: owned.folderId }).execute();
    await transaction
      .insertInto("item_version")
      .values({
        item_id: itemId,
        folder_key_id: keyId,
        number: 1,
        wrapped_key: "w",
        content_ciphertext: "c",
        signature: "s",
        signing_public_key: "k",
      })
      .execute();
    await transaction.insertInto("item_deleted").values({ item_id: itemId }).execute();
    return { keyId, memberId, itemId };
  })) as { keyId: string; memberId: string; itemId: string };
  const left = async () => {
    const { rows } = await sql<Record<string, number>>`select
      (select count(*)::integer from folder where id = ${owned.folderId}) as folder,
      (select count(*)::integer from folder_owner where folder_id = ${owned.folderId}) as owner,
      (select count(*)::integer from folder_key where folder_id = ${owned.folderId}) as key,
      (select count(*)::integer from folder_member where folder_id = ${owned.folderId}) as member,
      (select count(*)::integer from item where folder_id = ${owned.folderId}) as item,
      (select count(*)::integer from folder_key_wrap where folder_key_id = ${ids.keyId}) as wrap,
      (select count(*)::integer from item_version where item_id = ${ids.itemId}) as version,
      (select count(*)::integer from item_deleted where item_id = ${ids.itemId}) as deleted,
      (select count(*)::integer from folder_member_write where folder_member_id = ${ids.memberId}) as write`.execute(
      memory.database,
    );
    return rows[0];
  };
  const all = { folder: 1, owner: 1, key: 1, member: 2, item: 1, wrap: 2, version: 1, deleted: 1, write: 1 };
  expect(await left()).toEqual(all);
  // The member's account goes: its membership, permissions and wrap go; the folder and everything else stays.
  await memory.deleteAccount(memberAccountId);
  expect(await left()).toEqual({ ...all, member: 1, wrap: 1, write: 0 });
  // The owner's account goes: the folder goes, and everything under it.
  await memory.deleteAccount(owned.accountId);
  expect(await left()).toEqual({
    folder: 0,
    owner: 0,
    key: 0,
    member: 0,
    item: 0,
    wrap: 0,
    version: 0,
    deleted: 0,
    write: 0,
  });
});

test("an owner passes to another account inside one transaction, and the folder stays", async () => {
  const { folderId } = await folder();
  const nextOwner = await memory.createAccount();
  await inTransaction(async (transaction) => {
    await transaction.deleteFrom("folder_owner").where("folder_id", "=", folderId).execute();
    await transaction.insertInto("folder_owner").values({ folder_id: folderId, account_id: nextOwner }).execute();
  });
  expect(
    await memory.database.selectFrom("folder_owner").select("account_id").where("folder_id", "=", folderId).execute(),
  ).toEqual([{ account_id: nextOwner }]);
});

test("a member switched from an Access to an account inside one transaction stays, even once the Access goes", async () => {
  const { folderId } = await folder();
  const accessId = await memory.createAccess();
  const accountId = await memory.createAccount();
  const memberId = (await inTransaction(async (transaction) => {
    const { id } = await transaction
      .insertInto("folder_member")
      .values({ folder_id: folderId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("folder_member_access")
      .values({ folder_member_id: id, access_id: accessId })
      .execute();
    return id;
  })) as string;
  await inTransaction(async (transaction) => {
    await transaction.deleteFrom("folder_member_access").where("folder_member_id", "=", memberId).execute();
    await transaction
      .insertInto("folder_member_account")
      .values({ folder_member_id: memberId, account_id: accountId })
      .execute();
  });
  await memory.deleteAccess(accessId);
  expect(
    await memory.database
      .selectFrom("folder_member_account")
      .select("account_id")
      .where("folder_member_id", "=", memberId)
      .execute(),
  ).toEqual([{ account_id: accountId }]);
});

test("an Access deleted in a transaction that first touched its member row still commits", async () => {
  const actor = await memory.createActor();
  const { folderId } = await folder();
  const accessId = await memory.createAccess();
  const memberId = (await inTransaction(async (transaction) => {
    await sql`select set_config('calendar.actor', ${actor}, true)`.execute(transaction);
    const { id } = await transaction
      .insertInto("folder_member")
      .values({ folder_id: folderId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("folder_member_access")
      .values({ folder_member_id: id, access_id: accessId })
      .execute();
    return id;
  })) as string;
  await inTransaction(async (transaction) => {
    await sql`delete from account.application_account where id = ${actor}`.execute(transaction);
    await sql`delete from account.access where id = ${accessId}`.execute(transaction);
  });
  expect(await memory.database.selectFrom("folder_member").select("id").where("id", "=", memberId).execute()).toEqual(
    [],
  );
});

/** Makes a folder its owner's default; answers the row's account id. */
const makeDefault = (folderId: string, accountId: string) =>
  inTransaction((transaction) =>
    transaction.insertInto("folder_default").values({ folder_id: folderId, account_id: accountId }).execute(),
  );
const defaultOf = (folderId: string) =>
  memory.database.selectFrom("folder_default").select("account_id").where("folder_id", "=", folderId).execute();

test("an account has at most one default folder, and only one it owns, kept by the database itself", async () => {
  const first = await folder();
  await makeDefault(first.folderId, first.accountId);
  expect(await defaultOf(first.folderId)).toEqual([{ account_id: first.accountId }]);
  const second = await folder();
  await inTransaction((transaction) =>
    transaction
      .updateTable("folder_owner")
      .set({ account_id: first.accountId })
      .where("folder_id", "=", second.folderId)
      .execute(),
  );
  await expect(makeDefault(second.folderId, first.accountId)).rejects.toThrow("folder_default_account_id_key");
  await expect(makeDefault(first.folderId, first.accountId)).rejects.toThrow("folder_default_folder_id_key");
  const stranger = await folder();
  await expect(makeDefault(stranger.folderId, second.accountId)).rejects.toThrow("folder_default_owner_fkey");
  const audit = await memory.database
    .selectFrom("folder_default")
    .select(["id", "created_at"])
    .where("folder_id", "=", first.folderId)
    .executeTakeFirstOrThrow();
  expect(audit.id.charAt(14)).toBe("7");
  expect(audit.created_at).toBeInstanceOf(Date);
});

test("a folder passing to another owner drops its default, whether the owner row is replaced or updated", async () => {
  const replaced = await folder();
  await makeDefault(replaced.folderId, replaced.accountId);
  const nextOwner = await memory.createAccount();
  await inTransaction(async (transaction) => {
    await transaction.deleteFrom("folder_owner").where("folder_id", "=", replaced.folderId).execute();
    await transaction
      .insertInto("folder_owner")
      .values({ folder_id: replaced.folderId, account_id: nextOwner })
      .execute();
  });
  expect(await defaultOf(replaced.folderId)).toEqual([]);
  const updated = await folder();
  await makeDefault(updated.folderId, updated.accountId);
  await inTransaction((transaction) =>
    transaction
      .updateTable("folder_owner")
      .set({ account_id: nextOwner })
      .where("folder_id", "=", updated.folderId)
      .execute(),
  );
  expect(await defaultOf(updated.folderId)).toEqual([]);
  // An update that keeps the owner keeps the default.
  const kept = await folder();
  await makeDefault(kept.folderId, kept.accountId);
  await inTransaction((transaction) =>
    transaction
      .updateTable("folder_owner")
      .set({ account_id: kept.accountId })
      .where("folder_id", "=", kept.folderId)
      .execute(),
  );
  expect(await defaultOf(kept.folderId)).toEqual([{ account_id: kept.accountId }]);
  // The new owner may then make its own default.
  await makeDefault(updated.folderId, nextOwner);
  expect(await defaultOf(updated.folderId)).toEqual([{ account_id: nextOwner }]);
});

test("a default goes with its folder, and with its owner's account and everything else", async () => {
  const deleted = await folder();
  await makeDefault(deleted.folderId, deleted.accountId);
  await inTransaction((transaction) => transaction.deleteFrom("folder").where("id", "=", deleted.folderId).execute());
  expect(await defaultOf(deleted.folderId)).toEqual([]);
  const gone = await folder();
  await makeDefault(gone.folderId, gone.accountId);
  await memory.deleteAccount(gone.accountId);
  expect(await defaultOf(gone.folderId)).toEqual([]);
  expect(await memory.database.selectFrom("folder").select("id").where("id", "=", gone.folderId).execute()).toEqual([]);
});

test("a member's account or Access deleted marks its folder for a new key, once; a former one doesn't", async () => {
  const owned = await folder();
  const memberAccountId = await memory.createAccount();
  const accessId = await memory.createAccess();
  const formerAccountId = await memory.createAccount();
  await inTransaction(async (transaction) => {
    await transaction.insertInto("folder_key").values({ folder_id: owned.folderId, generation: 1 }).execute();
    for (const [table, column, id] of [
      ["folder_member_account", "account_id", memberAccountId],
      ["folder_member_access", "access_id", accessId],
      ["folder_member_account", "account_id", formerAccountId],
    ] as const) {
      const { id: memberId } = await transaction
        .insertInto("folder_member")
        .values({ folder_id: owned.folderId })
        .returning("id")
        .executeTakeFirstOrThrow();
      await transaction
        .insertInto(table)
        .values({ folder_member_id: memberId, [column]: id } as never)
        .execute();
      if (id === formerAccountId)
        await transaction.insertInto("folder_member_former").values({ folder_member_id: memberId }).execute();
    }
  });
  const state = async () => {
    const { rows } = await sql<Record<string, number>>`select
      (select count(*)::integer from folder_key_rotation where folder_id = ${owned.folderId}) as rotation,
      (select count(*)::integer from folder_member where folder_id = ${owned.folderId}) as member`.execute(
      memory.database,
    );
    return rows[0];
  };
  expect(await state()).toEqual({ rotation: 0, member: 4 });
  // A removed member already gave its place up (its removal rotated): its account going changes nothing.
  await memory.deleteAccount(formerAccountId);
  expect(await state()).toEqual({ rotation: 0, member: 3 });
  await memory.deleteAccount(memberAccountId);
  expect(await state()).toEqual({ rotation: 1, member: 2 });
  // One rotation for any number of departures.
  await memory.deleteAccess(accessId);
  expect(await state()).toEqual({ rotation: 1, member: 1 });
  // The owner going takes the folder and its rotation.
  await memory.deleteAccount(owned.accountId);
  expect(await state()).toEqual({ rotation: 0, member: 0 });
});

// The real path: the account site deletes an account (or an Access) acting as the account's own Application Account
// (`asActor`, which sets every product schema's actor setting), so the actor is gone by the time the folder's
// trigger marks the folder for a new key. The mark is a system job then (no `created_by`), and the deletion succeeds.
test.each(["calendar", "credentials"])(
  "in %s, a shared folder's member deleting its account or an Access acting as itself succeeds and marks the folder for a new key",
  async (schema) => {
    const testServer = await createTestServer();
    const { server } = testServer;
    try {
      await migrateFolder(server.database as never, { schema });
      const table = (name: string) => sql.table(`${schema}.${name}`);
      const owner = await createTestAccount(server.database, "owner");
      const applicationId = await createTestApplication(server.database, owner.accountId);
      /** A folder of the owner shared with one member (an account or an Access); answers its id. */
      const shared = async (member: { account_id: string } | { access_id: string }) => {
        const folderId = fresh();
        await server.database.transaction().execute(async (transaction) => {
          await sql`insert into ${table("folder")} (id, metadata_ciphertext, metadata_signature, metadata_signing_public_key)
            values (${folderId}, 'c', 's', 'k')`.execute(transaction);
          await sql`insert into ${table("folder_owner")} (folder_id, account_id) values (${folderId}, ${owner.accountId})`.execute(
            transaction,
          );
          const { rows } = await sql<{
            id: string;
          }>`insert into ${table("folder_member")} (folder_id) values (${folderId}) returning id`.execute(transaction);
          const memberId = rows[0]!.id;
          if ("account_id" in member)
            await sql`insert into ${table("folder_member_account")} (folder_member_id, account_id)
              values (${memberId}, ${member.account_id})`.execute(transaction);
          else
            await sql`insert into ${table("folder_member_access")} (folder_member_id, access_id)
              values (${memberId}, ${member.access_id})`.execute(transaction);
        });
        return folderId;
      };
      const rotations = async (folderId: string) => {
        const { rows } = await sql<{
          created_by: string | null;
        }>`select created_by from ${table("folder_key_rotation")} where folder_id = ${folderId}`.execute(
          server.database,
        );
        return rows;
      };
      const actingAs = (accountId: string, work: (database: typeof server.database) => Promise<unknown>) =>
        asActor(server.database, { accountId, applicationId }, (database) => work(database));

      // An account member deletes its account.
      const member = await createTestAccount(server.database, "member");
      await joinTestApplication(server.database, { accountId: member.accountId, applicationId });
      const accountFolder = await shared({ account_id: member.accountId });
      expect(
        await actingAs(member.accountId, (database) =>
          deleteAccount({ ...server, database }, { accountId: member.accountId }),
        ),
      ).toEqual({ deleted: true });
      expect(await rotations(accountFolder)).toEqual([{ created_by: null }]);

      // An account whose Access is a member deletes that Access: it still acts, so the mark is its own.
      await createTestAccount(server.database, "agent");
      const agent = await signInByEmail(testServer, "agent@example.com");
      await joinTestApplication(server.database, { accountId: agent.accountId, applicationId });
      const accessFolder = await shared({ access_id: agent.accessId });
      expect(
        await actingAs(agent.accountId, (database) =>
          deleteAccess(database, { accountId: agent.accountId, accessId: agent.accessId }),
        ),
      ).toEqual({ deleted: true });
      const { id: agentActor } = await server.database
        .selectFrom("application_account")
        .select("id")
        .where("account_id", "=", agent.accountId)
        .executeTakeFirstOrThrow();
      expect(await rotations(accessFolder)).toEqual([{ created_by: agentActor }]);

      // An account whose Access is a member deletes its account: the Access goes with it.
      await createTestAccount(server.database, "other");
      const other = await signInByEmail(testServer, "other@example.com");
      await joinTestApplication(server.database, { accountId: other.accountId, applicationId });
      const otherFolder = await shared({ access_id: other.accessId });
      expect(
        await actingAs(other.accountId, (database) =>
          deleteAccount({ ...server, database }, { accountId: other.accountId }),
        ),
      ).toEqual({ deleted: true });
      expect(await rotations(otherFolder)).toEqual([{ created_by: null }]);
    } finally {
      await testServer.close();
    }
  },
);

// An account or Access deleted leaves, in every folder it belonged to (not its own), an anonymous former member: no
// account or Access link, nothing but its public keys and their generation, so the items it signed still verify.
test.each(["calendar", "credentials"])(
  "in %s, a deleted account or Access stays an anonymous former member with only its public keys",
  async (schema) => {
    const testServer = await createTestServer();
    const { server } = testServer;
    try {
      await migrateFolder(server.database as never, { schema });
      const table = (name: string) => sql.table(`${schema}.${name}`);
      const owner = await createTestAccount(server.database, "owner");
      const applicationId = await createTestApplication(server.database, owner.accountId);
      const rows = async <Row>(query: ReturnType<typeof sql>) => (await query.execute(server.database)).rows as Row[];
      /** A member of a new folder of the owner, holding a wrap and every permission; answers the ids. */
      const join = async (member: { account_id: string } | { access_id: string }) => {
        const folderId = fresh();
        const memberId = await server.database.transaction().execute(async (transaction) => {
          await sql`insert into ${table("folder")} (id, metadata_ciphertext, metadata_signature, metadata_signing_public_key)
            values (${folderId}, 'c', 's', 'k')`.execute(transaction);
          await sql`insert into ${table("folder_owner")} (folder_id, account_id) values (${folderId}, ${owner.accountId})`.execute(
            transaction,
          );
          const key = (
            await sql<{
              id: string;
            }>`insert into ${table("folder_key")} (folder_id, generation) values (${folderId}, 1) returning id`.execute(
              transaction,
            )
          ).rows[0]!.id;
          const id = (
            await sql<{
              id: string;
            }>`insert into ${table("folder_member")} (folder_id) values (${folderId}) returning id`.execute(transaction)
          ).rows[0]!.id;
          if ("account_id" in member)
            await sql`insert into ${table("folder_member_account")} (folder_member_id, account_id)
              values (${id}, ${member.account_id})`.execute(transaction);
          else
            await sql`insert into ${table("folder_member_access")} (folder_member_id, access_id)
              values (${id}, ${member.access_id})`.execute(transaction);
          for (const type of ["write", "delete", "share", "invitation"])
            await sql`insert into ${table(`folder_member_${type}`)} (folder_member_id) values (${id})`.execute(
              transaction,
            );
          await sql`insert into ${table("folder_key_wrap")} (folder_key_id, folder_member_id, wrapped_key, signature, signing_public_key)
            values (${key}, ${id}, 'w', 's', 'k')`.execute(transaction);
          return id;
        });
        return { folderId, memberId };
      };
      /** What is left of a member: its anonymous keys, and whether anything else of it remains. */
      const left = async (memberId: string) => {
        const [state] = await rows<Record<string, unknown>>(sql`select
          (select count(*)::integer from ${table("folder_member")} where id = ${memberId}) as member,
          (select count(*)::integer from ${table("folder_member_account")} where folder_member_id = ${memberId}) +
          (select count(*)::integer from ${table("folder_member_access")} where folder_member_id = ${memberId}) as link,
          (select count(*)::integer from ${table("folder_member_former")} where folder_member_id = ${memberId}) as former,
          (select count(*)::integer from ${table("folder_key_wrap")} where folder_member_id = ${memberId}) +
          (select count(*)::integer from ${table("folder_member_write")} where folder_member_id = ${memberId}) +
          (select count(*)::integer from ${table("folder_member_delete")} where folder_member_id = ${memberId}) +
          (select count(*)::integer from ${table("folder_member_share")} where folder_member_id = ${memberId}) +
          (select count(*)::integer from ${table("folder_member_invitation")} where folder_member_id = ${memberId}) as rest`);
        const anonymous = await rows<Record<string, unknown>>(
          sql`select generation, encryption_public_key, signing_public_key from ${table("folder_member_anonymous")} where folder_member_id = ${memberId}`,
        );
        return { ...state, anonymous };
      };
      const rotations = async (folderId: string) =>
        (
          await rows<{ count: number }>(
            sql`select count(*)::integer as count from ${table("folder_key_rotation")} where folder_id = ${folderId}`,
          )
        )[0]!.count;
      const actingAs = (accountId: string, work: (database: typeof server.database) => Promise<unknown>) =>
        asActor(server.database, { accountId, applicationId }, (database) => work(database));
      const keys = async (accountId: string, generation: number, encryption: string, signing: string) =>
        sql`insert into account.account_key (account_id, generation, encryption_public_key, signing_public_key, private_key_ciphertext)
          values (${accountId}, ${generation}, ${encryption}, ${signing}, 'x')`.execute(server.database);

      // An account member deletes its account: its latest keys stay, nothing else.
      const member = await createTestAccount(server.database, "member");
      await joinTestApplication(server.database, { accountId: member.accountId, applicationId });
      await keys(member.accountId, 1, "old-encryption", "old-signing");
      await keys(member.accountId, 2, "member-encryption", "member-signing");
      const shared = await join({ account_id: member.accountId });
      const removed = await join({ account_id: member.accountId });
      await sql`insert into ${table("folder_member_former")} (folder_member_id) values (${removed.memberId})`.execute(
        server.database,
      );
      await sql`delete from ${table("folder_key_wrap")} where folder_member_id = ${removed.memberId}`.execute(
        server.database,
      );
      const ownFolder = fresh();
      await server.database.transaction().execute(async (transaction) => {
        await sql`insert into ${table("folder")} (id, metadata_ciphertext, metadata_signature, metadata_signing_public_key)
          values (${ownFolder}, 'c', 's', 'k')`.execute(transaction);
        await sql`insert into ${table("folder_owner")} (folder_id, account_id) values (${ownFolder}, ${member.accountId})`.execute(
          transaction,
        );
        const id = (
          await sql<{
            id: string;
          }>`insert into ${table("folder_member")} (folder_id) values (${ownFolder}) returning id`.execute(transaction)
        ).rows[0]!.id;
        await sql`insert into ${table("folder_member_account")} (folder_member_id, account_id) values (${id}, ${member.accountId})`.execute(
          transaction,
        );
      });
      expect(
        await actingAs(member.accountId, (database) =>
          deleteAccount({ ...server, database }, { accountId: member.accountId }),
        ),
      ).toEqual({ deleted: true });
      const anonymousKeys = [
        { generation: 2, encryption_public_key: "member-encryption", signing_public_key: "member-signing" },
      ];
      expect(await left(shared.memberId)).toEqual({ member: 1, link: 0, former: 1, rest: 0, anonymous: anonymousKeys });
      expect(await rotations(shared.folderId)).toBe(1);
      // A member removed before (no key since) keeps its keys too, and starts no rotation.
      expect(await left(removed.memberId)).toEqual({
        member: 1,
        link: 0,
        former: 1,
        rest: 0,
        anonymous: anonymousKeys,
      });
      expect(await rotations(removed.folderId)).toBe(0);
      // Its own folder went with it, keeping nothing.
      expect(await rows(sql`select id from ${table("folder")} where id = ${ownFolder}`)).toEqual([]);

      // An account deletes one of its Accesses (and still acts): the Access's keys stay, generation 1.
      const agent = await createTestAccount(server.database, "agent");
      const signed = await signInByEmail(testServer, "agent@example.com");
      await joinTestApplication(server.database, { accountId: agent.accountId, applicationId });
      await sql`insert into account.access_key (access_id, encryption_public_key, signing_public_key)
        values (${signed.accessId}, 'access-encryption', 'access-signing')`.execute(server.database);
      const accessFolder = await join({ access_id: signed.accessId });
      expect(
        await actingAs(agent.accountId, (database) =>
          deleteAccess(database, { accountId: agent.accountId, accessId: signed.accessId }),
        ),
      ).toEqual({ deleted: true });
      expect(await left(accessFolder.memberId)).toEqual({
        member: 1,
        link: 0,
        former: 1,
        rest: 0,
        anonymous: [
          { generation: 1, encryption_public_key: "access-encryption", signing_public_key: "access-signing" },
        ],
      });
      expect(await rotations(accessFolder.folderId)).toBe(1);

      // The owner going takes its folders, anonymous members and all.
      expect(await deleteAccount(server, { accountId: owner.accountId })).toEqual({ deleted: true });
      expect(await rows(sql`select id from ${table("folder_member_anonymous")}`)).toEqual([]);
    } finally {
      await testServer.close();
    }
  },
);

test("the account system's test-data reset still empties everything with both products' folders migrated", async () => {
  const testServer = await createTestServer();
  const { server } = testServer;
  try {
    for (const schema of ["calendar", "credentials"]) await migrateFolder(server.database as never, { schema });
    const owner = await createTestAccount(server.database, "owner");
    const people = [];
    for (let index = 0; index < 5; index += 1) {
      const person = await createTestAccount(server.database, `person-${index}`);
      await sql`insert into account.account_key (account_id, generation, encryption_public_key, signing_public_key, private_key_ciphertext)
        values (${person.accountId}, 1, ${`e-${index}`}, ${`s-${index}`}, 'x')`.execute(server.database);
      people.push(person.accountId);
    }
    // In each product, a folder of the owner shared with every person, and a folder of a person shared with the owner.
    for (const schema of ["calendar", "credentials"]) {
      const table = (name: string) => sql.table(`${schema}.${name}`);
      const folder = async (ownerId: string, members: string[]) => {
        const folderId = fresh();
        await server.database.transaction().execute(async (transaction) => {
          await sql`insert into ${table("folder")} (id, metadata_ciphertext, metadata_signature, metadata_signing_public_key)
            values (${folderId}, 'c', 's', 'k')`.execute(transaction);
          await sql`insert into ${table("folder_owner")} (folder_id, account_id) values (${folderId}, ${ownerId})`.execute(
            transaction,
          );
          for (const accountId of [ownerId, ...members]) {
            const id = (
              await sql<{
                id: string;
              }>`insert into ${table("folder_member")} (folder_id) values (${folderId}) returning id`.execute(
                transaction,
              )
            ).rows[0]!.id;
            await sql`insert into ${table("folder_member_account")} (folder_member_id, account_id)
              values (${id}, ${accountId})`.execute(transaction);
          }
        });
      };
      await folder(owner.accountId, people);
      await folder(people[0]!, [owner.accountId]);
    }
    expect(await resetAccountSystem(server)).toMatchObject({ reset: true });
    for (const schema of ["calendar", "credentials"])
      for (const name of ["folder", "folder_member", "folder_member_account", "folder_member_anonymous"])
        expect(
          (
            await sql<{
              count: number;
            }>`select count(*)::integer as count from ${sql.table(`${schema}.${name}`)}`.execute(server.database)
          ).rows[0]!.count,
          `${schema}.${name}`,
        ).toBe(0);
  } finally {
    await testServer.close();
  }
}, 120_000);
