import type { ColumnType, Generated } from "kysely";

/** The four audit columns every table has, filled by the audit trigger. */
interface Audit {
  created_at: Generated<Date>;
  created_by: ColumnType<string | null, string | undefined, never>;
  last_updated_at: ColumnType<Date | null, never, never>;
  last_updated_by: ColumnType<string | null, never, never>;
}

/** A row that links one thing (a presence or a type table without data of its own). */
type Link<Column extends string> = Audit & { id: Generated<string> } & Record<Column, string>;

/** The folders' tables, as Kysely sees them (in the product's schema, first in the search path). */
export interface FolderDatabase {
  folder: Audit & {
    id: string;
    metadata_ciphertext: string;
    metadata_signature: string;
    metadata_signing_public_key: string;
  };
  folder_owner: Link<"folder_id"> & { account_id: string };
  /** An account's default folder: at most one per account, of a folder it owns. */
  folder_default: Link<"folder_id"> & { account_id: string };
  folder_key: Audit & { id: Generated<string>; folder_id: string; generation: number };
  folder_key_rotation: Link<"folder_id">;
  folder_member: Link<"folder_id">;
  folder_member_account: Link<"folder_member_id"> & { account_id: string };
  folder_member_access: Link<"folder_member_id"> & { access_id: string };
  folder_member_write: Link<"folder_member_id">;
  folder_member_delete: Link<"folder_member_id">;
  folder_member_share: Link<"folder_member_id">;
  folder_member_invitation: Link<"folder_member_id">;
  folder_member_former: Link<"folder_member_id">;
  /** A member whose account or Access was deleted: its public keys and their generation, nothing else. */
  folder_member_anonymous: Link<"folder_member_id"> & {
    generation: number;
    encryption_public_key: string;
    signing_public_key: string;
  };
  folder_key_wrap: Audit & {
    id: Generated<string>;
    folder_key_id: string;
    folder_member_id: string;
    wrapped_key: string;
    signature: string;
    signing_public_key: string;
  };
  item: Link<"folder_id"> & { id: string };
  item_version: Audit & {
    id: Generated<string>;
    item_id: string;
    folder_key_id: string;
    number: number;
    wrapped_key: string;
    content_ciphertext: string;
    signature: string;
    signing_public_key: string;
  };
  item_deleted: Link<"item_id">;
}
