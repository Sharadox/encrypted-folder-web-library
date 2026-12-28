import type { FOLDER_API_PATH } from "@sharadox/encrypted-folder-web-library/folder-api-path";
import type { FolderRouteWay } from "@sharadox/encrypted-folder-web-library/folder-route-way/type";

/**
 * The folder API's Actions, for a product to declare in the account system with every way: `folder` (the folders
 * themselves and their keys), `item` (what is in them) and `folder-member` (sharing).
 *
 * @example
 * const actions = FOLDER_ACTIONS.map((identifier) => ({ identifier, ways: EVERY_WAY }));
 */
export const FOLDER_ACTIONS = ["folder", "item", "folder-member"] as const;

/**
 * The Action and way each folder API route does, which `answerFolderApi` asks the site's `authorize` about before
 * anything else (every route but `public-key-read`, account-web-library's): listing and reading are `read`; making
 * one `create`; renaming, rotating a key, moving, restoring, setting or accepting a member `write`; deleting and
 * removing `delete`.
 *
 * @example
 * FOLDER_ROUTE_WAY["item-move"]; // { action: "item", way: "write" }
 */
export const FOLDER_ROUTE_WAY: Readonly<
  Record<Exclude<keyof typeof FOLDER_API_PATH, "public-key-read">, FolderRouteWay>
> = {
  "folder-list": { action: "folder", way: "read" },
  "folder-create": { action: "folder", way: "create" },
  "folder-rename": { action: "folder", way: "write" },
  "folder-delete": { action: "folder", way: "delete" },
  "folder-key-rotate": { action: "folder", way: "write" },
  "folder-member-list": { action: "folder-member", way: "read" },
  "folder-member-add": { action: "folder-member", way: "create" },
  "folder-member-accept": { action: "folder-member", way: "write" },
  "folder-member-set": { action: "folder-member", way: "write" },
  "folder-member-remove": { action: "folder-member", way: "delete" },
  "item-list": { action: "item", way: "read" },
  "item-read": { action: "item", way: "read" },
  "item-create": { action: "item", way: "create" },
  "item-write": { action: "item", way: "write" },
  "item-move": { action: "item", way: "write" },
  "item-delete": { action: "item", way: "delete" },
  "item-restore": { action: "item", way: "write" },
};
