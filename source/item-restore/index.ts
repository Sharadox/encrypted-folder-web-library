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
 * `POST /api/item/restore`: takes an item out of the trash, by a member of its folder who may delete; restoring one
 * that isn't there changes nothing.
 *
 * @example
 * await restoreItem(context, { itemId });
 */
export function restoreItem(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { itemId } = parseFolderBody("item-restore", input);
    return changeInTransaction(context, async (database) => {
      const folderId = await lockItem(database, itemId);
      await checkMember(database, folderId, caller, { permission: "delete" });
      await database.deleteFrom("item_deleted").where("item_id", "=", itemId).execute();
      return {};
    });
  });
}
