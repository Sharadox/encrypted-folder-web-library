import { sql } from "kysely";
import { expect, test } from "vitest";
import { emptyTrash, TRASH_DAYS } from "@sharadox/encrypted-folder-web-library/trash-empty";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";

test("deletes the items in the trash for 30 days or more, keeping the newer and the kept ones", async () => {
  const api = await createTestFolderApi();
  try {
    const owner = await api.addAccount("owner");
    const folderId = await api.createFolder(owner);
    const [old, recent, kept] = [
      await api.createItem(owner, folderId),
      await api.createItem(owner, folderId),
      await api.createItem(owner, folderId),
    ];
    await api.request(owner, "/api/item/delete", { itemId: old });
    await api.request(owner, "/api/item/delete", { itemId: recent });
    const day = 24 * 60 * 60 * 1000;
    // The audit trigger keeps created_at as it was: put the deletion back in time without it.
    await sql`alter table item_deleted disable trigger audit`.execute(api.memory.database);
    await api.memory.database
      .updateTable("item_deleted")
      .set({ created_at: new Date(Date.now() - 31 * day) })
      .where("item_id", "=", old)
      .execute();
    await sql`alter table item_deleted enable trigger audit`.execute(api.memory.database);
    expect(TRASH_DAYS).toBe(30);
    expect(await emptyTrash(api.memory.database)).toBe(1);
    const left = await api.memory.database.selectFrom("item").select("id").orderBy("id").execute();
    expect(left.map(({ id }) => id)).toEqual([recent, kept]);
    expect(await emptyTrash(api.memory.database, { now: Date.now() + 31 * day })).toBe(1);
  } finally {
    await api.close();
  }
});
