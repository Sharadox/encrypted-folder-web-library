import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { prepareReadable } from "@sharadox/encrypted-folder-web-library/readable-prepare";
import {
  changeInTransaction,
  checkMember,
  checkWritable,
  lockItem,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/item/write`: a new version of an item, by a member of its folder who may write, under the current
 * generation (a conflict during a rotation or under another one). The new version becomes current; the old ones stay.
 * An optional `readable` part (NOT encrypted) goes through the context's `readable` hook in the same transaction:
 * refused or failed, no version is added.
 *
 * @example
 * await writeItem(context, { itemId, generation: 1, version });
 */
export function writeItem(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const body = parseFolderBody("item-write", input);
    const { itemId, generation, version } = body;
    const readable = prepareReadable(context, body);
    return changeInTransaction(context, async (database) => {
      const folderId = await lockItem(database, itemId);
      await checkMember(database, folderId, caller, { permission: "write" });
      const key = await checkWritable(database, folderId, generation);
      readable.check();
      const { number } = await database
        .selectFrom("item_version")
        .select((expression) => expression.fn.max("number").as("number"))
        .where("item_id", "=", itemId)
        .executeTakeFirstOrThrow();
      await database
        .insertInto("item_version")
        .values({
          item_id: itemId,
          folder_key_id: key.id,
          number: number + 1,
          wrapped_key: version.wrappedKey,
          content_ciphertext: version.contentCiphertext,
          signature: version.signature,
          signing_public_key: version.signingPublicKey,
        })
        .execute();
      await readable.write(database, itemId);
      return {};
    });
  });
}
