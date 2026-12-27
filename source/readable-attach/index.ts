import type { FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { ItemEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";

/**
 * Gives items the product's readable part (NOT encrypted: Calendar's event times) from its `readable` hook, with one
 * `read` for all of them (never one per item). An item the hook's map has nothing for, every item when the context
 * has no hook, and an empty list (no call at all) stay as they are. Call it after the permission checks.
 *
 * @example
 * const items = await attachReadable(context, await readItemEntries(context.database, { itemId }));
 */
export async function attachReadable(context: FolderContext, entries: ItemEntry[]): Promise<ItemEntry[]> {
  const hook = context.readable;
  if (!hook || entries.length === 0) return entries;
  const readable = await hook.read(
    context.database,
    entries.map((entry) => entry.id),
  );
  return entries.map((entry) => (readable.has(entry.id) ? { ...entry, readable: readable.get(entry.id) } : entry));
}
