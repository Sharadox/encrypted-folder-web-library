/**
 * The folder API's paths, the same on every product built on folders (Sharadox Calendar, Sharadox Credentials):
 * reads are `GET` with query parameters, changes `POST` with a JSON body (`FolderApiBody`). `public-key-read` is
 * account-web-library's route, not this library's: `answerFolderApi` leaves it to the site.
 *
 * It is end-to-end-encryption-web-library's `FOLDER_API_PATH` itself, so the server and the client never drift.
 *
 * @example
 * // src/app/api/item/create/route.ts
 * FOLDER_API_PATH["item-create"]; // "/api/item/create"
 */
export { FOLDER_API_PATH } from "@sharadox/end-to-end-encryption-web-library/folder-api";
