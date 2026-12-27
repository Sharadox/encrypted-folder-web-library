import { afterAll, beforeAll, expect, test } from "vitest";
import { readItem } from "@sharadox/encrypted-folder-web-library/item-read";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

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
