import { afterAll, beforeAll, expect, test } from "vitest";
import { readItem } from "@sharadox/encrypted-folder-web-library/item-read";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi, TestFolderApiUser } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";
import type { FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

/** A product hook whose readable parts are `known`, recording every `read` call's item ids. */
const readingContext = (user: TestFolderApiUser | undefined, known: Map<string, unknown>) => {
  const calls: string[][] = [];
  const context: FolderContext = {
    ...api.context(user),
    readable: {
      check: () => true,
      write: async () => undefined,
      read: async (database, itemIds) => {
        expect(database).toBe(api.memory.database);
        calls.push(itemIds);
        return new Map(itemIds.filter((id) => known.has(id)).map((id) => [id, known.get(id)]));
      },
    },
  };
  return { context, calls };
};

test("reads an item's newest version for a member; refuses strangers; a missing item is not found", async () => {
  const owner = await api.addAccount("owner");
  const stranger = await api.addAccount("stranger");
  const folderId = await api.createFolder(owner);
  const itemId = await api.createItem(owner, folderId, "first");
  await api.request(owner, "/api/item/write", { itemId, generation: 1, version: api.version(owner, "second") });
  expect(await readItem(api.context(owner), { item: itemId })).toEqual({
    status: 200,
    body: { id: itemId, folderId, generation: 1, version: api.version(owner, "second"), deleted: false },
  });
  expect((await api.request(stranger, `/api/item/read?item=${itemId}`)).status).toBe(403);
  expect(await api.request(owner, `/api/item/read?item=${api.newId()}`)).toEqual({
    status: 404,
    body: { error: "not-found" },
  });
  expect((await api.request(owner, "/api/item/read")).status).toBe(404);
  expect((await readItem(api.context(), { item: itemId })).status).toBe(401);
});

test("reads the product's readable part once, after the permission checks, and leaves it out when there is none", async () => {
  const owner = await api.addAccount("readable-owner");
  const stranger = await api.addAccount("readable-stranger");
  const folderId = await api.createFolder(owner);
  const itemId = await api.createItem(owner, folderId);
  const plainId = await api.createItem(owner, folderId);
  const { context, calls } = readingContext(owner, new Map([[itemId, null]]));
  expect(await readItem(context, { item: itemId })).toMatchObject({
    status: 200,
    body: { id: itemId, readable: null },
  });
  const plain = await readItem(context, { item: plainId });
  expect("readable" in (plain.body as object)).toBe(false);
  expect(calls).toEqual([[itemId], [plainId]]);
  const refused = readingContext(stranger, new Map([[itemId, null]]));
  expect((await readItem(refused.context, { item: itemId })).status).toBe(403);
  expect(refused.calls).toEqual([]);
});
