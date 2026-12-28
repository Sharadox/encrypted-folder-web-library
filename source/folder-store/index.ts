import { sql, type Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import type { FolderCaller, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { FolderPermission, ItemEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import type { StoredMember } from "@sharadox/encrypted-folder-web-library/folder-store/type";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import { isUuidVersion7 } from "@sharadox/encrypted-folder-web-library/uuid-version-7-check";

type Database = Kysely<FolderDatabase>;

/**
 * The permissions' presence tables, by the permission each holds.
 *
 * @example
 * PERMISSION_TABLE.write; // "folder_member_write"
 */
export const PERMISSION_TABLE = {
  write: "folder_member_write",
  delete: "folder_member_delete",
  share: "folder_member_share",
} as const;

/**
 * The caller, or a refusal as `unauthorized` when the site found no valid session or token.
 *
 * @example
 * const caller = requireCaller(context);
 */
export function requireCaller(context: FolderContext): FolderCaller {
  if (!context.identity) throw new FolderRefusal("unauthorized");
  return context.identity;
}

/**
 * The caller's id as stored: an account's own id (`ownerAccountId`), an Access's id (its identifier on the wire).
 *
 * @example
 * callerId({ kind: "account", identifier: "ana", ownerAccountId }); // ownerAccountId
 */
export function callerId(caller: FolderCaller): string {
  return caller.kind === "account" ? caller.ownerAccountId : caller.identifier;
}

/**
 * Runs a change in one transaction (or the site's own, when `database` already is one), acting as the context's
 * Application Account (`<schema>.actor`) when it names one.
 *
 * @example
 * await changeInTransaction(context, (database) => database.deleteFrom("folder").where("id", "=", id).execute());
 */
export function changeInTransaction<Result>(context: FolderContext, work: (database: Database) => Promise<Result>) {
  return inTransaction(context.database, async (database) => {
    if (context.actor)
      await sql`select set_config(${`${context.actor.schema}.actor`}, ${context.actor.applicationAccountId}, true)`.execute(
        database,
      );
    return work(database);
  });
}

/**
 * Locks a folder's row until the transaction ends, so its changes (a rotation, a write) happen one at a time; a
 * folder that doesn't exist (or an id that can't be one) is refused as `not-found`.
 *
 * @example
 * await lockFolder(database, folderId);
 */
export async function lockFolder(database: Database, folderId: string | undefined): Promise<void> {
  const found =
    isUuidVersion7(folderId) &&
    (await database.selectFrom("folder").select("id").where("id", "=", folderId).forUpdate().executeTakeFirst());
  if (!found) throw new FolderRefusal("not-found");
}

/**
 * Whether a folder exists, without locking it (for reads); refused as `not-found` otherwise.
 *
 * @example
 * await findFolder(database, query.folder);
 */
export async function findFolder(database: Database, folderId: string | undefined): Promise<string> {
  const found =
    isUuidVersion7(folderId) &&
    (await database.selectFrom("folder").select("id").where("id", "=", folderId).executeTakeFirst());
  if (!found) throw new FolderRefusal("not-found");
  return found.id;
}

/**
 * The folder an item is in, or a refusal as `not-found`.
 *
 * @example
 * const folderId = await findItemFolder(database, itemId);
 */
export async function findItemFolder(database: Database, itemId: string | undefined): Promise<string> {
  const found =
    isUuidVersion7(itemId) &&
    (await database.selectFrom("item").select("folder_id").where("id", "=", itemId).executeTakeFirst());
  if (!found) throw new FolderRefusal("not-found");
  return found.folder_id;
}

/**
 * Locks the folder an item is in, then the item, and answers the folder; an item moved meanwhile is a conflict.
 *
 * @example
 * const folderId = await lockItem(database, itemId);
 */
export async function lockItem(database: Database, itemId: string): Promise<string> {
  const folderId = await findItemFolder(database, itemId);
  await lockFolder(database, folderId);
  const still = await database
    .selectFrom("item")
    .select("id")
    .where("id", "=", itemId)
    .where("folder_id", "=", folderId)
    .forUpdate()
    .executeTakeFirst();
  if (!still) throw new FolderRefusal("conflict");
  return folderId;
}

/**
 * Every member of a folder, former ones too, in the order they joined.
 *
 * @example
 * const members = await readMembers(database, folderId);
 */
export async function readMembers(database: Database, folderId: string): Promise<StoredMember[]> {
  const rows = await database
    .selectFrom("folder_member as m")
    .leftJoin("folder_member_account as a", "a.folder_member_id", "m.id")
    .leftJoin("folder_member_access as x", "x.folder_member_id", "m.id")
    .leftJoin("folder_member_write as w", "w.folder_member_id", "m.id")
    .leftJoin("folder_member_delete as d", "d.folder_member_id", "m.id")
    .leftJoin("folder_member_share as s", "s.folder_member_id", "m.id")
    .leftJoin("folder_member_invitation as i", "i.folder_member_id", "m.id")
    .leftJoin("folder_member_former as f", "f.folder_member_id", "m.id")
    .leftJoin("folder_member_anonymous as y", "y.folder_member_id", "m.id")
    .leftJoin("folder_owner as o", (join) =>
      join.onRef("o.folder_id", "=", "m.folder_id").onRef("o.account_id", "=", "a.account_id"),
    )
    .select([
      "m.id",
      "a.account_id",
      "x.access_id",
      "w.id as write_id",
      "d.id as delete_id",
      "s.id as share_id",
      "i.id as invitation_id",
      "f.id as former_id",
      "o.id as owner_id",
      "y.encryption_public_key as anonymous_encryption_public_key",
      "y.signing_public_key as anonymous_signing_public_key",
    ])
    .where("m.folder_id", "=", folderId)
    .orderBy("m.id")
    .execute();
  return rows.map((row) => {
    const stored = {
      id: row.id,
      permission: { write: row.write_id !== null, delete: row.delete_id !== null, share: row.share_id !== null },
      owner: row.owner_id !== null,
      invitation: row.invitation_id !== null,
      former: row.former_id !== null,
    };
    // An anonymous member (its account or Access deleted) is known by its own id and carries its public keys.
    if (row.anonymous_signing_public_key !== null)
      return {
        ...stored,
        kind: "anonymous",
        referenceId: row.id,
        publicKeys: {
          encryptionPublicKey: row.anonymous_encryption_public_key!,
          signingPublicKey: row.anonymous_signing_public_key,
        },
      };
    return { ...stored, kind: row.account_id ? "account" : "access", referenceId: (row.account_id ?? row.access_id)! };
  });
}

/**
 * The caller's current (not former) membership among a folder's members, or undefined.
 *
 * @example
 * const own = findCaller(members, caller);
 */
export function findCaller(members: StoredMember[], caller: FolderCaller): StoredMember | undefined {
  const id = callerId(caller);
  return members.find((member) => !member.former && member.kind === caller.kind && member.referenceId === id);
}

/**
 * The caller's membership if it accepted and has the permission (and owns the folder, when `owner`), else a
 * refusal as `forbidden`: the reference server's rule.
 *
 * @example
 * await checkMember(database, folderId, caller, { permission: "write" });
 */
export async function checkMember(
  database: Database,
  folderId: string,
  caller: FolderCaller,
  { permission, owner = false }: { permission?: keyof FolderPermission; owner?: boolean } = {},
): Promise<{ own: StoredMember; members: StoredMember[] }> {
  const members = await readMembers(database, folderId);
  const own = findCaller(members, caller);
  if (!own || own.invitation || (permission && !own.permission[permission]) || (owner && !own.owner))
    throw new FolderRefusal("forbidden");
  return { own, members };
}

/**
 * A folder's current key: its newest generation.
 *
 * @example
 * const { id, generation } = await readFolderKey(database, folderId);
 */
export async function readFolderKey(database: Database, folderId: string): Promise<{ id: string; generation: number }> {
  return database
    .selectFrom("folder_key")
    .select(["id", "generation"])
    .where("folder_id", "=", folderId)
    .orderBy("generation", "desc")
    .limit(1)
    .executeTakeFirstOrThrow();
}

/**
 * Whether a member's removal is waiting for the next generation.
 *
 * @example
 * if (await isRotating(database, folderId)) // refuse writes
 */
export async function isRotating(database: Database, folderId: string): Promise<boolean> {
  return (
    (await database
      .selectFrom("folder_key_rotation")
      .select("id")
      .where("folder_id", "=", folderId)
      .executeTakeFirst()) !== undefined
  );
}

/**
 * The folder's current key when a write under `generation` may happen: refused with `rotation` while the folder waits
 * for its next generation (a member removed or deleted), and as a conflict under any other generation, so nothing is
 * written under a key a member who left had.
 *
 * @example
 * const key = await checkWritable(database, folderId, body.generation);
 */
export async function checkWritable(
  database: Database,
  folderId: string,
  generation: number,
): Promise<{ id: string; generation: number }> {
  const key = await readFolderKey(database, folderId);
  if (await isRotating(database, folderId)) throw new FolderRefusal("rotation");
  if (generation !== key.generation) throw new FolderRefusal("conflict");
  return key;
}

/**
 * Sets a member's permissions: a presence row for each one granted, none for the others.
 *
 * @example
 * await setPermissions(database, memberId, { write: true, delete: false, share: false });
 */
export async function setPermissions(
  database: Database,
  memberId: string,
  permission: FolderPermission,
): Promise<void> {
  for (const name of ["write", "delete", "share"] as const) {
    const table = PERMISSION_TABLE[name];
    if (permission[name])
      await database
        .insertInto(table)
        .values({ folder_member_id: memberId })
        .onConflict((conflict) => conflict.column("folder_member_id").doNothing())
        .execute();
    else await database.deleteFrom(table).where("folder_member_id", "=", memberId).execute();
  }
}

/**
 * Adds a member with its type, permissions, invitation (when not yet accepted) and its wrap of a key; answers its id.
 *
 * @example
 * const memberId = await insertMember(database, { folderId, kind: "account", referenceId, permission, invitation: true, wrap });
 */
export async function insertMember(
  database: Database,
  input: {
    folderId: string;
    kind: "account" | "access";
    referenceId: string;
    permission: FolderPermission;
    invitation: boolean;
    wrap: { folderKeyId: string; wrappedKey: string; signature: string; signingPublicKey: string };
  },
): Promise<string> {
  const { id } = await database
    .insertInto("folder_member")
    .values({ folder_id: input.folderId })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (input.kind === "account")
    await database
      .insertInto("folder_member_account")
      .values({ folder_member_id: id, account_id: input.referenceId })
      .execute();
  else
    await database
      .insertInto("folder_member_access")
      .values({ folder_member_id: id, access_id: input.referenceId })
      .execute();
  await setPermissions(database, id, input.permission);
  if (input.invitation)
    await database.insertInto("folder_member_invitation").values({ folder_member_id: id }).execute();
  await database
    .insertInto("folder_key_wrap")
    .values({
      folder_key_id: input.wrap.folderKeyId,
      folder_member_id: id,
      wrapped_key: input.wrap.wrappedKey,
      signature: input.wrap.signature,
      signing_public_key: input.wrap.signingPublicKey,
    })
    .execute();
  return id;
}

/**
 * The caller's own public keys (for the signing key stored with each wrap it signs); refused as `forbidden` when
 * the site has none for it (an account that hasn't set up encryption).
 *
 * @example
 * const { signingPublicKey } = await readCallerKeys(context, caller);
 */
export async function readCallerKeys(context: FolderContext, caller: FolderCaller) {
  const keys = await context.readPublicKeys({ kind: caller.kind, identifier: caller.identifier }, caller);
  if (!keys) throw new FolderRefusal("forbidden");
  return keys;
}

/**
 * Items as the API hands them: each with its newest version, the generation of the key that version is under, and
 * whether it is in the trash; those of a folder after a cursor (by id) or one by its id.
 *
 * @example
 * const [entry] = await readItemEntries(database, { itemId });
 */
export async function readItemEntries(
  database: Database,
  filter: { itemId: string } | { folderId: string; after?: string; limit: number },
): Promise<ItemEntry[]> {
  let query = database
    .selectFrom("item as i")
    .innerJoin("item_version as v", "v.item_id", "i.id")
    .innerJoin("folder_key as k", "k.id", "v.folder_key_id")
    .leftJoin("item_deleted as d", "d.item_id", "i.id")
    .where("v.number", "=", (expression) =>
      expression
        .selectFrom("item_version as n")
        .select((newest) => newest.fn.max("n.number").as("number"))
        .whereRef("n.item_id", "=", "i.id"),
    )
    .select([
      "i.id",
      "i.folder_id",
      "k.generation",
      "v.wrapped_key",
      "v.content_ciphertext",
      "v.signature",
      "v.signing_public_key",
      "d.id as deleted_id",
    ])
    .orderBy("i.id");
  if ("itemId" in filter) query = query.where("i.id", "=", filter.itemId);
  else {
    query = query.where("i.folder_id", "=", filter.folderId).limit(filter.limit);
    if (filter.after) query = query.where("i.id", ">", filter.after);
  }
  return (await query.execute()).map((row) => ({
    id: row.id,
    folderId: row.folder_id,
    generation: row.generation,
    version: {
      wrappedKey: row.wrapped_key,
      contentCiphertext: row.content_ciphertext,
      signature: row.signature,
      signingPublicKey: row.signing_public_key,
    },
    deleted: row.deleted_id !== null,
  }));
}
