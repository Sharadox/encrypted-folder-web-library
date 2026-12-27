import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  changeInTransaction,
  checkMember,
  lockFolder,
  requireCaller,
  setPermissions,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/folder/member/set`: sets a current member's permissions (write, delete, share), by a member who may
 * share. The owner keeps all of them: changing the owner's is a conflict.
 *
 * @example
 * await setFolderMember(context, { folderId, memberId, permission: { write: true, delete: false, share: false } });
 */
export function setFolderMember(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { folderId, memberId, permission } = parseFolderBody("folder-member-set", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      const { members } = await checkMember(database, folderId, caller, { permission: "share" });
      const target = members.find((member) => member.id === memberId && !member.former);
      if (!target) throw new FolderRefusal("not-found");
      if (target.owner) throw new FolderRefusal("conflict");
      await setPermissions(database, memberId, permission);
      return {};
    });
  });
}
