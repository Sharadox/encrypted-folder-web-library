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
 * `POST /api/folder/rename`: new sealed metadata (name, color, description) for a folder, by a member who may share.
 *
 * @example
 * await renameFolder(context, { folderId, metadata });
 */
export function renameFolder(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { folderId, metadata } = parseFolderBody("folder-rename", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      await checkMember(database, folderId, caller, { permission: "share" });
      await database
        .updateTable("folder")
        .set({
          metadata_ciphertext: metadata.ciphertext,
          metadata_signature: metadata.signature,
          metadata_signing_public_key: metadata.signingPublicKey,
        })
        .where("id", "=", folderId)
        .execute();
      return {};
    });
  });
}
