import { afterAll, beforeAll, expect, test } from "vitest";
import { deleteItem } from "@sharadox/encrypted-folder-web-library/item-delete";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("a member who may delete puts an item in the trash, twice is the same; others are refused", async () => {
  const owner = await api.addAccount("owner");
  const writer = await api.addAccount("writer");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, writer, { write: true, delete: false, share: false });
  const itemId = await api.createItem(owner, folderId);
  expect(await api.request(writer, "/api/item/delete", { itemId })).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
  expect(await deleteItem(api.context(owner), { itemId })).toEqual({ status: 200, body: {} });
  expect((await api.request(owner, "/api/item/delete", { itemId })).status).toBe(200);
  expect((await api.request(owner, `/api/item/read?item=${itemId}`)).body).toMatchObject({ deleted: true });
  expect((await api.request(owner, "/api/item/delete", { itemId: api.newId() })).status).toBe(404);
});
