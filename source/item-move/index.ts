import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import {
  changeInTransaction,
  checkMember,
  checkWritable,
  findItemFolder,
  lockFolder,
  lockItem,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/item/move`: moves an item to another folder, by a member who may write in both, with its item key
 * rewrapped under the target's current generation (a conflict during the target's rotation or under another
 * generation). Only the current version moves its key; the content stays as it was.
 *
 * @example
 * await moveItem(context, { itemId, folderId: target, generation: 1, wrappedKey });
 */
export function moveItem(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { itemId, folderId, generation, wrappedKey } = parseFolderBody("item-move", input);
    return changeInTransaction(context, async (database) => {
      const from = await findItemFolder(database, itemId);
      // Both folders are locked in the order of their ids, so two moves the other way never wait on each other.
      for (const id of [from, folderId].sort()) await lockFolder(database, id);
      await lockItem(database, itemId);
      await checkMember(database, from, caller, { permission: "write" });
      await checkMember(database, folderId, caller, { permission: "write" });
      const key = await checkWritable(database, folderId, generation);
      await database.updateTable("item").set({ folder_id: folderId }).where("id", "=", itemId).execute();
      await database
        .updateTable("item_version")
        .set({ wrapped_key: wrappedKey, folder_key_id: key.id })
        .where("item_id", "=", itemId)
        .where("number", "=", (expression) =>
          expression
            .selectFrom("item_version as newest")
            .select((version) => version.fn.max("newest.number").as("number"))
            .where("newest.item_id", "=", itemId),
        )
        .execute();
      return {};
    });
  });
}
