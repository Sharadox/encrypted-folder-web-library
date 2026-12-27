import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { parseFolderBody } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  changeInTransaction,
  checkMember,
  insertMember,
  lockFolder,
  readCallerKeys,
  readFolderKey,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `POST /api/folder/member/add`: invites an account (by its Identifier) or an artificial-intelligence Access (by its
 * id) with the permissions given and its signed wrap of the current key, by a member who may share. The new member
 * sees the folder as an invitation until it accepts. `not-found` when the site has no public keys for it; a
 * conflict when it already is a member.
 *
 * @example
 * await addFolderMember(context, { folderId, member: { kind: "account", identifier: "ana" }, permission, wrappedKey, signature });
 */
export function addFolderMember(context: FolderContext, input: unknown): Promise<FolderAnswer<Record<string, never>>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const { folderId, member, permission, wrappedKey, signature } = parseFolderBody("folder-member-add", input);
    return changeInTransaction(context, async (database) => {
      await lockFolder(database, folderId);
      const { members } = await checkMember(database, folderId, caller, { permission: "share" });
      const keys = await context.readPublicKeys(member, caller);
      if (!keys) throw new FolderRefusal("not-found");
      if (members.some((one) => !one.former && one.kind === member.kind && one.referenceId === keys.id))
        throw new FolderRefusal("conflict");
      const signer = await readCallerKeys(context, caller);
      const key = await readFolderKey(database, folderId);
      await insertMember(database, {
        folderId,
        kind: member.kind,
        referenceId: keys.id,
        permission,
        invitation: true,
        wrap: { folderKeyId: key.id, wrappedKey, signature, signingPublicKey: signer.signingPublicKey },
      });
      return {};
    });
  });
}
