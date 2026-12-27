import type {
  FolderAnswer,
  FolderContext,
  FolderQuery,
} from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { ItemPage } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import { attachReadable } from "@sharadox/encrypted-folder-web-library/readable-attach";
import {
  checkMember,
  findFolder,
  readItemEntries,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";
import { isUuidVersion7 } from "@sharadox/encrypted-folder-web-library/uuid-version-7-check";

/**
 * The most items one page holds (and how many when the client doesn't say).
 *
 * @example
 * await listItems(context, { folder: folderId, limit: String(ITEM_PAGE_MAXIMUM) });
 */
export const ITEM_PAGE_MAXIMUM = 100;

/**
 * `GET /api/item/list?folder=&cursor=&limit=`: a page of a folder's items (trash included), each with its newest
 * version, for a member who accepted. Keyset paging by item id (UUIDv7s, so about the order they were made):
 * `cursor` is the last id of the page before, `limit` from 1 to 100 (more is taken as 100), and `nextCursor` is null
 * on the last page. With the context's `readable` hook, each item carries its readable part (one `read` per page).
 *
 * @example
 * const answer = await listItems(context, { folder: folderId, limit: "50" });
 */
export function listItems(context: FolderContext, query: FolderQuery): Promise<FolderAnswer<ItemPage>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const folderId = await findFolder(context.database, query.folder);
    await checkMember(context.database, folderId, caller);
    const limit = query.limit === undefined ? ITEM_PAGE_MAXIMUM : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1) throw new FolderRefusal("invalid");
    if (query.cursor !== undefined && !isUuidVersion7(query.cursor)) throw new FolderRefusal("invalid");
    const size = Math.min(limit, ITEM_PAGE_MAXIMUM);
    const items = await readItemEntries(context.database, { folderId, after: query.cursor, limit: size + 1 });
    const page = items.slice(0, size);
    return { items: await attachReadable(context, page), nextCursor: items.length > size ? page.at(-1)!.id : null };
  });
}
