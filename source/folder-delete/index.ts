import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import {
  changeInTransaction,
  checkMember,
  lockFolder,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/folder/delete`: deletes a folder with its keys, members, wraps and items, by its owner only.
 *
 * @example
 * await deleteFolder(context, { folderId });
 */
export function deleteFolder(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { folderId } = parseFolderBody("folder-delete", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      await checkMember(database, folderId, caller, { owner: true });
      await database.deleteFrom("folder").where("id", "=", folderId).execute();
      return {};
    });
  });
}
