import type {
  FolderAnswer,
  FolderContext,
  FolderQuery,
} from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { MemberEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import {
  findCaller,
  findFolder,
  readMembers,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `GET /api/folder/member/list?folder=`: every member of a folder (invited and former ones too, the latter kept to
 * check what they signed), each with its identifier and current public keys, for any current member, invited or not.
 * A member whose keys the site can't read makes it `not-found`, as the reference server does.
 *
 * @example
 * const answer = await listFolderMembers(context, { folder: folderId });
 */
export function listFolderMembers(
  context: FolderContext,
  query: FolderQuery,
): Promise<FolderAnswer<{ members: MemberEntry[] }>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const folderId = await findFolder(context.database, query.folder);
    const members = await readMembers(context.database, folderId);
    if (!findCaller(members, caller)) throw new FolderRefusal("forbidden");
    const entries: MemberEntry[] = [];
    for (const member of members) {
      const { id, kind, permission, owner, invitation, former } = member;
      if (kind === "anonymous") {
        entries.push({ id, kind, identifier: null, ...member.publicKeys!, permission, owner, invitation, former });
        continue;
      }
      const keys = await context.readPublicKeys({ kind, id: member.referenceId }, caller);
      if (!keys) throw new FolderRefusal("not-found");
      entries.push({
        id,
        kind,
        identifier: keys.identifier,
        encryptionPublicKey: keys.encryptionPublicKey,
        signingPublicKey: keys.signingPublicKey,
        permission,
        owner,
        invitation,
        former,
      });
    }
    return { members: entries };
  });
}
