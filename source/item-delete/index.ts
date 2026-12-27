import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import {
  changeInTransaction,
  checkMember,
  lockItem,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/item/delete`: puts an item in the trash (emptied after 30 days by `emptyTrash`), by a member of its
 * folder who may delete; deleting it again changes nothing.
 *
 * @example
 * await deleteItem(context, { itemId });
 */
export function deleteItem(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { itemId } = parseFolderBody("item-delete", input);
    return changeInTransaction(context, async (database) => {
      const folderId = await lockItem(database, itemId);
      await checkMember(database, folderId, caller, { permission: "delete" });
      await database
        .insertInto("item_deleted")
        .values({ item_id: itemId })
        .onConflict((conflict) => conflict.column("item_id").doNothing())
        .execute();
      return {};
    });
  });
}
