// The folder API's wire types are end-to-end-encryption-web-library's own (its `folder-api/type` and the two types it
// takes from `item-encrypt/type`), so the server and the client never drift.
export type * from "@sharadox/end-to-end-encryption-web-library/folder-api/type";
export type { FolderMetadataSealed, ItemVersion } from "@sharadox/end-to-end-encryption-web-library/item-encrypt/type";
