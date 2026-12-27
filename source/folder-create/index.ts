import type {
  FolderAnswer,
  FolderContext,
  PublicKeyRecord,
} from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  changeInTransaction,
  insertMember,
  readCallerKeys,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

const ALL = { write: true, delete: true, share: true };

/**
 * `POST /api/folder/create`: a new folder under the id its client made (a UUIDv7, unused), its sealed metadata and
 * the folder key's first generation wrapped to each member (the caller among them; an agent's Access wraps to its
 * owner account too). Every member gets every permission; the caller's account (an Access's owner account) owns
 * it. Refused as a conflict when the id is taken, the caller has no wrap or someone has two; `not-found` when a
 * member has no public keys. With `default: true` the folder also becomes its owner account's default folder, in the
 * same transaction: at most one per account, kept by the database's unique index (never a read first), so two made at
 * once leave one; another is refused as `default-exists` (409) and nothing is written.
 *
 * @example
 * await createFolder(context, { id, metadata, wraps: [{ kind: "account", identifier: "ana", wrappedKey, signature }] });
 */
export function createFolder(context: FolderContext, input: unknown): Promise<FolderAnswer<{ id: string }>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { id, metadata, wraps, default: isDefault } = parseFolderBody("folder-create", input);
    const names = wraps.map((wrap) => `${wrap.kind}:${wrap.identifier}`);
    if (!names.includes(`${caller.kind}:${caller.identifier}`) || new Set(names).size !== names.length)
      throw new FolderRefusal("conflict");
    const signer = await readCallerKeys(context, caller);
    const members: { wrap: (typeof wraps)[number]; keys: PublicKeyRecord }[] = [];
    for (const wrap of wraps) {
      const keys = await context.readPublicKeys({ kind: wrap.kind, identifier: wrap.identifier }, caller);
      if (!keys) throw new FolderRefusal("not-found");
      members.push({ wrap, keys });
    }
    return changeInTransaction(context, async (database) => {
      const taken = await database.selectFrom("folder").select("id").where("id", "=", id).executeTakeFirst();
      if (taken) throw new FolderRefusal("conflict");
      await database
        .insertInto("folder")
        .values({
          id,
          metadata_ciphertext: metadata.ciphertext,
          metadata_signature: metadata.signature,
          metadata_signing_public_key: metadata.signingPublicKey,
        })
        .execute();
      await database.insertInto("folder_owner").values({ folder_id: id, account_id: caller.ownerAccountId }).execute();
      if (isDefault) {
        const made = await database
          .insertInto("folder_default")
          .values({ folder_id: id, account_id: caller.ownerAccountId })
          .onConflict((conflict) => conflict.column("account_id").doNothing())
          .returning("id")
          .executeTakeFirst();
        if (!made) {
          // Undone here too, for a site that runs the handler inside its own transaction and commits it.
          await database.deleteFrom("folder").where("id", "=", id).execute();
          throw new FolderRefusal("default-exists");
        }
      }
      const key = await database
        .insertInto("folder_key")
        .values({ folder_id: id, generation: 1 })
        .returning("id")
        .executeTakeFirstOrThrow();
      for (const { wrap, keys } of members)
        await insertMember(database, {
          folderId: id,
          kind: wrap.kind,
          referenceId: keys.id,
          permission: ALL,
          invitation: false,
          wrap: {
            folderKeyId: key.id,
            wrappedKey: wrap.wrappedKey,
            signature: wrap.signature,
            signingPublicKey: signer.signingPublicKey,
          },
        });
      return { id };
    });
  });
}
