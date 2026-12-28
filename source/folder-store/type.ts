import type { FolderPermission } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";

/** A folder's member as stored: its type, the account's or Access's id, and its presence rows. */
export interface StoredMember {
  id: string;
  /** An account, an Access, or `anonymous`: one whose account or Access was deleted (always former). */
  kind: "account" | "access" | "anonymous";
  /** The account's or Access's id; an anonymous member's own id. */
  referenceId: string;
  /** An anonymous member's public keys (base64url), kept from its account or Access. */
  publicKeys?: { encryptionPublicKey: string; signingPublicKey: string };
  permission: FolderPermission;
  owner: boolean;
  invitation: boolean;
  former: boolean;
}
