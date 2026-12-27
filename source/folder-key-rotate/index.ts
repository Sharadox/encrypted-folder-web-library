import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  changeInTransaction,
  checkMember,
  isRotating,
  lockFolder,
  readCallerKeys,
  readFolderKey,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/** Whether two lists of ids hold exactly the same ids, each once. */
const sameIds = (given: string[], expected: string[]) =>
  given.length === expected.length &&
  new Set(given).size === given.length &&
  expected.every((id) => given.includes(id));

/**
 * `POST /api/folder/key/rotate`: after a removal, the next generation of the folder key, by a member who may share:
 * new sealed metadata, a signed wrap for every current member and the rewrapped key of every item in the folder
 * (trash included), each exactly once. Each item's current version takes its new wrapped key under the new
 * generation (older versions stay under theirs), and writes are taken again. A conflict when no rotation is
 * pending, the generation isn't the next one, or anyone or anything is left out or added.
 *
 * @example
 * await rotateFolderKey(context, { folderId, generation: 2, metadata, wraps, items });
 */
export function rotateFolderKey(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { folderId, generation, metadata, wraps, items } = parseFolderBody("folder-key-rotate", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      const { members } = await checkMember(database, folderId, caller, { permission: "share" });
      const current = await readFolderKey(database, folderId);
      const inFolder = await database.selectFrom("item").select("id").where("folder_id", "=", folderId).execute();
      const covers =
        sameIds(
          wraps.map((wrap) => wrap.memberId),
          members.filter((member) => !member.former).map((member) => member.id),
        ) &&
        sameIds(
          items.map((item) => item.itemId),
          inFolder.map((item) => item.id),
        );
      if (!(await isRotating(database, folderId)) || generation !== current.generation + 1 || !covers)
        throw new FolderRefusal("conflict");
      const signer = await readCallerKeys(context, caller);
      const key = await database
        .insertInto("folder_key")
        .values({ folder_id: folderId, generation })
        .returning("id")
        .executeTakeFirstOrThrow();
      for (const wrap of wraps)
        await database
          .insertInto("folder_key_wrap")
          .values({
            folder_key_id: key.id,
            folder_member_id: wrap.memberId,
            wrapped_key: wrap.wrappedKey,
            signature: wrap.signature,
            signing_public_key: signer.signingPublicKey,
          })
          .execute();
      for (const item of items)
        await database
          .updateTable("item_version")
          .set({ wrapped_key: item.wrappedKey, folder_key_id: key.id })
          .where("item_id", "=", item.itemId)
          .where("number", "=", (expression) =>
            expression
              .selectFrom("item_version as newest")
              .select((version) => version.fn.max("newest.number").as("number"))
              .where("newest.item_id", "=", item.itemId),
          )
          .execute();
      await database
        .updateTable("folder")
        .set({
          metadata_ciphertext: metadata.ciphertext,
          metadata_signature: metadata.signature,
          metadata_signing_public_key: metadata.signingPublicKey,
        })
        .where("id", "=", folderId)
        .execute();
      await database.deleteFrom("folder_key_rotation").where("folder_id", "=", folderId).execute();
      return {};
    });
  });
}
