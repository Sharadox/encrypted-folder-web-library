import type {
  FolderAnswer,
  FolderContext,
  FolderQuery,
} from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { ItemEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { attachReadable } from "@sharadox/encrypted-folder-web-library/readable-attach";
import {
  checkMember,
  findItemFolder,
  readItemEntries,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `GET /api/item/read?item=`: one item with its newest version, for a member of its folder who accepted, and its
 * readable part when the context has a `readable` hook that holds one.
 *
 * @example
 * const answer = await readItem(context, { item: itemId });
 */
export function readItem(context: FolderContext, query: FolderQuery): Promise<FolderAnswer<ItemEntry>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const folderId = await findItemFolder(context.database, query.item);
    await checkMember(context.database, folderId, caller);
    const [entry] = await attachReadable(context, await readItemEntries(context.database, { itemId: query.item! }));
    return entry!;
  });
}
