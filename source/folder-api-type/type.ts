// These wire types mirror end-to-end-encryption-web-library's `folder-api/type` (and the two types it takes from its
// `item-encrypt/type`) word for word. They move to an import of that package once it is on npm; until then any
// change there is made here too.

/** One encrypted version of an item, as the server keeps it (base64url strings). */
export type ItemVersion = {
  /** The item key, wrapped under the folder key. */
  wrappedKey: string;
  /** The item's JSON, padded and encrypted under the item key. */
  contentCiphertext: string;
  /** The author's signature over the item and its content. */
  signature: string;
  /** The author's Ed25519 public key. */
  signingPublicKey: string;
};

/** A folder's encrypted metadata (its name, color…), signed. */
export type FolderMetadataSealed = { ciphertext: string; signature: string; signingPublicKey: string };

/** What a member may do in a folder besides reading (holding the key is reading). */
export type FolderPermission = { write: boolean; delete: boolean; share: boolean };

/** A signed folder key wrap as the server hands it to the member it belongs to. */
export type FolderWrapEntry = { wrappedKey: string; signature: string; signingPublicKey: string };

/** One folder the caller belongs to (`GET /api/folder/list`). */
export type FolderEntry = {
  id: string;
  /** The folder key's current generation. */
  generation: number;
  metadata: FolderMetadataSealed;
  permission: FolderPermission;
  owner: boolean;
  /** A member was removed and the next generation isn't in place yet: writes are refused. */
  rotation: boolean;
  /** Not accepted yet. */
  invitation: boolean;
  /** The caller's own wrap of the current generation's key. */
  wrap: FolderWrapEntry;
};

/** Who a member is: an account, or an artificial-intelligence Access. */
export type MemberIdentity = { kind: "account" | "access"; identifier: string };

/** A folder's member (`GET /api/folder/member/list`); `former` members are kept while items they signed remain. */
export type MemberEntry = MemberIdentity & {
  id: string;
  encryptionPublicKey: string;
  signingPublicKey: string;
  permission: FolderPermission;
  owner: boolean;
  invitation: boolean;
  former: boolean;
};

/** An account's or an Access's public keys (`GET /api/account/public-key/read`). */
export type PublicKeyEntry = MemberIdentity & {
  generation: number;
  encryptionPublicKey: string;
  signingPublicKey: string;
};

/** One item (`GET /api/item/list`, `/api/item/read`). */
export type ItemEntry = { id: string; folderId: string; generation: number; version: ItemVersion; deleted: boolean };

/** A page of items. */
export type ItemPage = { items: ItemEntry[]; nextCursor: string | null };

/** The bodies of the folder API's changes (all `POST`, JSON). */
export type FolderApiBody = {
  "folder-create": {
    id: string;
    metadata: FolderMetadataSealed;
    wraps: (MemberIdentity & { wrappedKey: string; signature: string })[];
  };
  "folder-rename": { folderId: string; metadata: FolderMetadataSealed };
  "folder-delete": { folderId: string };
  "folder-member-add": {
    folderId: string;
    member: MemberIdentity;
    permission: FolderPermission;
    wrappedKey: string;
    signature: string;
  };
  "folder-member-accept": { folderId: string };
  "folder-member-set": { folderId: string; memberId: string; permission: FolderPermission };
  "folder-member-remove": { folderId: string; memberId: string };
  "folder-key-rotate": {
    folderId: string;
    generation: number;
    metadata: FolderMetadataSealed;
    wraps: { memberId: string; wrappedKey: string; signature: string }[];
    items: { itemId: string; wrappedKey: string }[];
  };
  "item-create": { id: string; folderId: string; generation: number; version: ItemVersion };
  "item-write": { itemId: string; generation: number; version: ItemVersion };
  "item-move": { itemId: string; folderId: string; generation: number; wrappedKey: string };
  "item-delete": { itemId: string };
  "item-restore": { itemId: string };
};

/** Every change the folder API takes. */
export type FolderApiChange = keyof FolderApiBody;
