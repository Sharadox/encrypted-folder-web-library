import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  changeInTransaction,
  checkMember,
  lockFolder,
  readFolderKey,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/folder/member/remove`: removes a current member, by a member who may share (never the owner, a
 * conflict). At once the member becomes former, every wrap of theirs is deleted (the server stops handing them
 * anything) and a rotation starts, refusing writes until the remover's client sends the next generation
 * (`/api/folder/key/rotate`). Answers that generation.
 *
 * @example
 * const answer = await removeFolderMember(context, { folderId, memberId }); // { status: 200, body: { generation: 2 } }
 */
export function removeFolderMember(
  context: FolderContext,
  input: unknown,
): Promise<FolderAnswer<{ generation: number }>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { folderId, memberId } = parseFolderBody("folder-member-remove", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      const { members } = await checkMember(database, folderId, caller, { permission: "share" });
      const target = members.find((member) => member.id === memberId && !member.former);
      if (!target) throw new FolderRefusal("not-found");
      if (target.owner) throw new FolderRefusal("conflict");
      await database.insertInto("folder_member_former").values({ folder_member_id: memberId }).execute();
      await database.deleteFrom("folder_key_wrap").where("folder_member_id", "=", memberId).execute();
      await database
        .insertInto("folder_key_rotation")
        .values({ folder_id: folderId })
        .onConflict((conflict) => conflict.column("folder_id").doNothing())
        .execute();
      return { generation: (await readFolderKey(database, folderId)).generation + 1 };
    });
  });
}
