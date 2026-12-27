/**
 * The folder API's paths, the same on every product built on folders (Sharadox Calendar, Sharadox Credentials):
 * reads are `GET` with query parameters, changes `POST` with a JSON body (`FolderApiBody`). `public-key-read` is
 * account-web-library's route, not this library's: `answerFolderApi` leaves it to the site.
 *
 * Mirrors `FOLDER_API_PATH` of end-to-end-encryption-web-library's `folder-api` word for word; it moves to an import
 * of that package once it is on npm.
 *
 * @example
 * // src/app/api/item/create/route.ts
 * FOLDER_API_PATH["item-create"]; // "/api/item/create"
 */
export const FOLDER_API_PATH = {
  "folder-list": "/api/folder/list",
  "folder-create": "/api/folder/create",
  "folder-rename": "/api/folder/rename",
  "folder-delete": "/api/folder/delete",
  "folder-member-list": "/api/folder/member/list",
  "folder-member-add": "/api/folder/member/add",
  "folder-member-accept": "/api/folder/member/accept",
  "folder-member-set": "/api/folder/member/set",
  "folder-member-remove": "/api/folder/member/remove",
  "folder-key-rotate": "/api/folder/key/rotate",
  "item-list": "/api/item/list",
  "item-read": "/api/item/read",
  "item-create": "/api/item/create",
  "item-write": "/api/item/write",
  "item-move": "/api/item/move",
  "item-delete": "/api/item/delete",
  "item-restore": "/api/item/restore",
  "public-key-read": "/api/account/public-key/read",
} as const;
