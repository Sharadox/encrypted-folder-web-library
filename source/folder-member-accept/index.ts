import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  changeInTransaction,
  findCaller,
  lockFolder,
  readMembers,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/folder/member/accept`: the invited caller accepts a folder, which then opens to it (accepting again
 * changes nothing). Anyone who isn't a member is refused as `forbidden`.
 *
 * @example
 * await acceptFolderMember(context, { folderId });
 */
export function acceptFolderMember(
  context: FolderContext,
  input: unknown,
): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { folderId } = parseFolderBody("folder-member-accept", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      const own = findCaller(await readMembers(database, folderId), caller);
      if (!own) throw new FolderRefusal("forbidden");
      await database.deleteFrom("folder_member_invitation").where("folder_member_id", "=", own.id).execute();
      return {};
    });
  });
}
