import type { Kysely } from "kysely";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import type { FolderRefusalReason } from "@sharadox/encrypted-folder-web-library/folder-refusal/type";

/** Who calls: an account, or an artificial-intelligence Access, as the site resolved it from cookies or a token. */
export interface FolderCaller {
  kind: "account" | "access";
  /**
   * The identifier the folder API's wire uses for it (and the client puts in its associated data): an account's
   * Identifier, an Access's id.
   */
  identifier: string;
  /** The account it is (an account) or belongs to (an Access): the owner of the folders it makes. */
  ownerAccountId: string;
}

/** Whose public keys to read: by the identifier on the wire, or by the account's or Access's id stored here. */
export type PublicKeyLookup =
  { kind: "account" | "access"; identifier: string } | { kind: "account" | "access"; id: string };

/** An account's or an Access's current public keys, with both its ids. */
export interface PublicKeyRecord {
  /** The account's or Access's id (`account.account.id`, `account.access.id`). */
  id: string;
  /** Its identifier on the wire (an account's Identifier, an Access's id). */
  identifier: string;
  encryptionPublicKey: string;
  signingPublicKey: string;
}

/** What every handler of the folder API needs from the site. */
export interface FolderContext {
  /** The database, with the product's schema (`calendar`, `credentials`) first in its search path. */
  database: Kysely<FolderDatabase>;
  /** The caller, or null when the request carries no valid session or token (every handler then answers 401). */
  identity: FolderCaller | null;
  /**
   * Reads public keys (account-web-library's `readAccountPublicKey`, `readAccessKey`…): null when nobody has that
   * identifier or id, or the caller may not see it (an Access of another account). Rate limiting is the site's.
   */
  readPublicKeys: (lookup: PublicKeyLookup, caller: FolderCaller) => Promise<PublicKeyRecord | null>;
  /** Who acts, for the audit columns: the caller's Application Account, set as `<schema>.actor` in each change. */
  actor?: { schema: string; applicationAccountId: string };
}

/** A handler's answer: its JSON body and HTTP status. */
export type FolderAnswer<Body = unknown> =
  { status: 200; body: Body } | { status: 400 | 401 | 403 | 404 | 405 | 409; body: { error: FolderRefusalReason } };

/** The query parameters of a read (`folder`, `item`, `cursor`, `limit`). */
export type FolderQuery = Readonly<Record<string, string | undefined>>;
