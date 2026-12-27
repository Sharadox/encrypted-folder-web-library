import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  changeInTransaction,
  checkMember,
  checkWritable,
  lockFolder,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/item/create`: a new item under the id its client made (a UUIDv7, unused) with its first version, by a
 * member who may write, under the folder's current generation; a conflict during a rotation, under another
 * generation, or for a taken id.
 *
 * @example
 * await createItem(context, { id, folderId, generation: 1, version });
 */
export function createItem(context: FolderContext, input: unknown): Promise<FolderAnswer<{ id: string }>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { id, folderId, generation, version } = parseFolderBody("item-create", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      await checkMember(database, folderId, caller, { permission: "write" });
      const key = await checkWritable(database, folderId, generation);
      if (await database.selectFrom("item").select("id").where("id", "=", id).executeTakeFirst())
        throw new FolderRefusal("conflict");
      await database.insertInto("item").values({ id, folder_id: folderId }).execute();
      await database
        .insertInto("item_version")
        .values({
          item_id: id,
          folder_key_id: key.id,
          number: 1,
          wrapped_key: version.wrappedKey,
          content_ciphertext: version.contentCiphertext,
          signature: version.signature,
          signing_public_key: version.signingPublicKey,
        })
        .execute();
      return { id };
    });
  });
}
