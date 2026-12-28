import type { Kysely } from "kysely";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import type { FolderRefusalReason } from "@sharadox/encrypted-folder-web-library/folder-refusal/type";
import type { FolderAuthorization, FolderRouteWay } from "@sharadox/encrypted-folder-web-library/folder-route-way/type";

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
  /**
   * May the caller do this Action's way (`FOLDER_ROUTE_WAY`)? The account system's answer (account-web-library's
   * `may` for the caller's Access in the product's Application): asked once per request, after the caller, the path
   * and the method, before anything is read; a refusal answers 403 `{ error: "forbidden", reason }` (`prohibition`
   * for a Ban, `authentication` for a way that needs a fresh sign-in). Leave it out and only folder membership
   * decides.
   */
  authorize?: (need: FolderRouteWay) => Promise<FolderAuthorization>;
  /** Who acts, for the audit columns: the caller's Application Account, set as `<schema>.actor` in each change. */
  actor?: { schema: string; applicationAccountId: string };
  /**
   * The product's readable part of an item: what its server must read, stored NOT encrypted in its own table
   * (Sharadox Calendar's event times, for reminders), in the same transaction as the item's create or write, so the
   * two never half-fail, and given back by `item-list` and `item-read` as each entry's `readable`. Leave it out (Credentials) and a body carrying `readable` is refused as `invalid`.
   * `item-move`, `item-delete` and `item-restore` never call it: the product's table follows the item by its foreign
   * key (`references item (id) on delete cascade`), and a deleted item's readable part stays until it is purged.
   */
  readable?: FolderReadableHook;
}

/**
 * How a product stores an item's readable part (see `FolderContext.readable`).
 *
 * @example
 * const readable: FolderReadableHook = {
 *   check: (value) => isEventTime(value),
 *   write: async (transaction, itemId, value) => {
 *     await transaction.withTables<{ event_time: EventTimeTable }>().insertInto("event_time")
 *       .values({ item_id: itemId, ...toColumns(value) })
 *       .onConflict((conflict) => conflict.column("item_id").doUpdateSet(toColumns(value)))
 *       .execute();
 *   },
 *   read: async (database, itemIds) => {
 *     const rows = await database.withTables<{ event_time: EventTimeTable }>().selectFrom("event_time")
 *       .selectAll().where("item_id", "in", itemIds).execute();
 *     return new Map(rows.map((row) => [row.item_id, fromColumns(row)]));
 *   },
 * };
 */
export interface FolderReadableHook {
  /**
   * Whether the value (any JSON, at most `READABLE_MAXIMUM_LENGTH` bytes) is what the product takes: false refuses
   * the whole change as `invalid`. Called after the permission checks, before anything is written.
   */
  check(readable: unknown): boolean;
  /**
   * Stores the value for `itemId`, with `transaction` (the item's own, its audit actor set): a throw rolls the item
   * back too. Called after the item's rows are written; on an `item-write`, it replaces what the item had.
   */
  write(transaction: Kysely<FolderDatabase>, itemId: string, readable: unknown): Promise<void>;
  /**
   * The readable parts of `itemIds` (the items of one `item-list` page or one `item-read`), by item id: called once
   * per request, after the permission checks, never for an empty list. An item missing from the map answers without
   * `readable`.
   */
  read(database: Kysely<FolderDatabase>, itemIds: string[]): Promise<Map<string, unknown>>;
}

/** A handler's answer: its JSON body and HTTP status. */
export type FolderAnswer<Body = unknown> =
  { status: 200; body: Body } | { status: 400 | 401 | 403 | 404 | 405 | 409; body: { error: FolderRefusalReason } };

/** The query parameters of a read (`folder`, `item`, `cursor`, `limit`). */
export type FolderQuery = Readonly<Record<string, string | undefined>>;
