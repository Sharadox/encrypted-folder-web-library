import type { FolderPermission } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";

/** A folder's member as stored: its type, the account's or Access's id, and its presence rows. */
export interface StoredMember {
  id: string;
  kind: "account" | "access";
  /** The account's or Access's id. */
  referenceId: string;
  permission: FolderPermission;
  owner: boolean;
  invitation: boolean;
  former: boolean;
}
