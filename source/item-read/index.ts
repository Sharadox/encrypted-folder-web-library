import type {
  FolderAnswer,
  FolderContext,
  FolderQuery,
} from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { ItemEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import {
  checkMember,
  findItemFolder,
  readItemEntries,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `GET /api/item/read?item=`: one item with its newest version, for a member of its folder who accepted.
 *
 * @example
 * const answer = await readItem(context, { item: itemId });
 */
export function readItem(context: FolderContext, query: FolderQuery): Promise<FolderAnswer<ItemEntry>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const folderId = await findItemFolder(context.database, query.item);
    await checkMember(context.database, folderId, caller);
    const [entry] = await readItemEntries(context.database, { itemId: query.item! });
    return entry!;
  });
}
