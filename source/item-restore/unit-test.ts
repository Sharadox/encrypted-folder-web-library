import { afterAll, beforeAll, expect, test } from "vitest";
import { restoreItem } from "@sharadox/encrypted-folder-web-library/item-restore";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("a member who may delete takes an item out of the trash; others are refused", async () => {
  const owner = await api.addAccount("owner");
  const writer = await api.addAccount("writer");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, writer, { write: true, delete: false, share: false });
  const itemId = await api.createItem(owner, folderId);
  await api.request(owner, "/api/item/delete", { itemId });
  expect(await api.request(writer, "/api/item/restore", { itemId })).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
  expect(await restoreItem(api.context(owner), { itemId })).toEqual({ status: 200, body: {} });
  expect((await api.request(owner, `/api/item/read?item=${itemId}`)).body).toMatchObject({ deleted: false });
  expect((await api.request(owner, "/api/item/restore", { itemId })).status).toBe(200);
  expect((await api.request(owner, "/api/item/restore", { itemId: "missing" })).status).toBe(404);
});
