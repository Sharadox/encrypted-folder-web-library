import type { FOLDER_ACTIONS } from "@sharadox/encrypted-folder-web-library/folder-route-way";

/** One of the folder API's Actions: `folder`, `item` or `folder-member` (sharing). */
export type FolderAction = (typeof FOLDER_ACTIONS)[number];

/** The four ways an Action is done, as the account system names them. */
export type FolderWay = "create" | "read" | "write" | "delete";

/** The Action and way a folder API route does. */
export interface FolderRouteWay {
  action: FolderAction;
  way: FolderWay;
}

/** What the site's `authorize` answers: allowed, or refused with the account system's reason. */
export type FolderAuthorization = { allowed: true } | { allowed: false; reason: string };
