import type { Kysely } from "kysely";
import type { FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";

/** The two steps of an item's readable part, run inside the item's transaction. */
export interface ReadableStep {
  /** Runs the product's check (after the permission checks, before any write): `invalid` when it says no. */
  check: () => void;
  /** Writes the readable part through the product's hook, after the item's own rows, in the same transaction. */
  write: (transaction: Kysely<FolderDatabase>, itemId: string) => Promise<void>;
}

/**
 * Prepares an item create's or write's optional readable part (not encrypted, for what the product's server must
 * read: Calendar's event times). A body without one gives steps that do nothing (the hook is never called); a body
 * with one but a context without `readable` is refused as `invalid` at once.
 *
 * @example
 * const readable = prepareReadable(context, body);
 * // in the transaction, after the permission checks:
 * readable.check();
 * // … the item's own rows …
 * await readable.write(database, itemId);
 */
export function prepareReadable(context: FolderContext, body: { readable?: unknown }): ReadableStep {
  if (!("readable" in body)) return { check: () => undefined, write: async () => undefined };
  const hook = context.readable;
  if (!hook) throw new FolderRefusal("invalid");
  const { readable } = body;
  return {
    check: () => {
      if (!hook.check(readable)) throw new FolderRefusal("invalid");
    },
    write: (transaction, itemId) => hook.write(transaction, itemId, readable),
  };
}
